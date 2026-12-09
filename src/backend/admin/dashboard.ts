import type { Client } from "@libsql/client";

/**
 * The owner's dashboard (Settings, Admin), from what the app records: runs,
 * usage rows, questions, saved reports and events (events.ts). Runs, answers
 * and reports count only what accounts did; tokens, cost and credits count
 * every recorded step (evaluation and scripts included), as they are spent.
 * Days are UTC. A year is shown by week.
 */

export const RANGES = [7, 30, 90, 365] as const;
export type Range = (typeof RANGES)[number];

export function isRange(value: number): value is Range {
  return (RANGES as readonly number[]).includes(value);
}

export interface Bucket {
  /** First day of the bucket (YYYY-MM-DD). */
  start: string;
  finished: number;
  stopped: number;
  failed: number;
  refused: number;
  limited: number;
  /** Run time of finished runs started in the bucket, in minutes; null without one. */
  p50Minutes: number | null;
  p95Minutes: number | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  firecrawlCredits: number;
  tavilyCredits: number;
}

export interface ToolCalls {
  provider: string;
  kind: "model" | "search" | "page_read";
  /** Calls made to the service (cache hits not included). */
  calls: number;
  failed: number;
  /** Answers taken from the cache instead: free, not a call. */
  cached: number;
}

export interface DashboardError {
  at: string;
  message: string;
  runId: string | null;
}

export interface Dashboard {
  range: Range;
  bucket: "day" | "week";
  buckets: Bucket[];
  kpi: {
    runs: number;
    /** Finished of the runs that ended (finished, stopped or failed); null when none ended. */
    finishedPct: number | null;
    medianMinutes: number | null;
    tokens: number;
    costUsd: number;
    questions: number;
  };
  output: { savedReports: number; sources: number; questions: number; activeAccounts: number };
  tools: ToolCalls[];
  inputCheck: { passed: number; refused: number };
  errors: DashboardError[];
}

const DAY_MS = 86_400_000;
/** A gap between two steps longer than this is a pause (the user's review), not work. */
export const PAUSE_MS = 3 * 60_000;

/** Nearest-rank percentile of sorted numbers. */
export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

/** Working time of a run: from its start through each step, leaving out pauses longer than PAUSE_MS. */
export function workingMs(startedAt: string, stepTimes: string[]): number {
  const times = [Date.parse(startedAt), ...stepTimes.map((t) => Date.parse(t))].filter(Number.isFinite).sort((a, b) => a - b);
  let total = 0;
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1];
    if (gap <= PAUSE_MS) total += gap;
  }
  return total;
}

const round = (n: number, places = 4) => Math.round(n * 10 ** places) / 10 ** places;

export async function dashboardStats(db: Client, range: Range, now: Date = new Date()): Promise<Dashboard> {
  const days = Array.from({ length: range }, (_, i) => new Date(now.getTime() - (range - 1 - i) * DAY_MS).toISOString().slice(0, 10));
  const since = days[0];
  const weekly = range > 90;
  const indexOfDay = new Map(days.map((d, i) => [d, weekly ? Math.floor(i / 7) : i]));
  const buckets: Bucket[] = [];
  days.forEach((day, i) => {
    if (weekly && i % 7 !== 0) return;
    buckets.push({ start: day, finished: 0, stopped: 0, failed: 0, refused: 0, limited: 0, p50Minutes: null, p95Minutes: null, inputTokens: 0, outputTokens: 0, costUsd: 0, firecrawlCredits: 0, tavilyCredits: 0 });
  });
  const at = (day: string): Bucket | undefined => {
    const i = indexOfDay.get(day.slice(0, 10));
    return i === undefined ? undefined : buckets[i];
  };

  // Runs of accounts, by the day they started.
  const runs = await db.execute({
    sql: `SELECT id, status, created_at, user_id FROM runs WHERE user_id IS NOT NULL AND substr(created_at, 1, 10) >= ?`,
    args: [since],
  });
  let ended = 0;
  let finished = 0;
  const doneRuns: { id: string; createdAt: string }[] = [];
  for (const r of runs.rows) {
    const b = at(String(r.created_at));
    const status = String(r.status);
    if (status === "done") {
      finished++;
      doneRuns.push({ id: String(r.id), createdAt: String(r.created_at) });
      if (b) b.finished++;
    }
    if (status === "stopped" && b) b.stopped++;
    if (status === "failed" && b) b.failed++;
    if (status === "done" || status === "stopped" || status === "failed") ended++;
  }

  // Run time of finished runs, review pauses left out.
  const minutesByBucket = new Map<Bucket, number[]>();
  const allMinutes: number[] = [];
  if (doneRuns.length > 0) {
    const steps = await db.execute({
      sql: `SELECT run_id, created_at FROM usage_events WHERE run_id IN (${doneRuns.map(() => "?").join(",")}) ORDER BY created_at`,
      args: doneRuns.map((r) => r.id),
    });
    const times = new Map<string, string[]>();
    for (const s of steps.rows) {
      const list = times.get(String(s.run_id)) ?? [];
      list.push(String(s.created_at));
      times.set(String(s.run_id), list);
    }
    for (const run of doneRuns) {
      const ms = workingMs(run.createdAt, times.get(run.id) ?? []);
      if (ms <= 0) continue;
      const minutes = ms / 60_000;
      allMinutes.push(minutes);
      const b = at(run.createdAt);
      if (b) minutesByBucket.set(b, [...(minutesByBucket.get(b) ?? []), minutes]);
    }
  }
  for (const [b, list] of minutesByBucket) {
    list.sort((x, y) => x - y);
    b.p50Minutes = round(percentile(list, 50)!, 2);
    b.p95Minutes = round(percentile(list, 95)!, 2);
  }
  allMinutes.sort((x, y) => x - y);

  // Refused input and limits reached on new runs.
  const events = await db.execute({
    sql: `SELECT event, created_at, json_extract(detail_json, '$.route') AS route FROM app_events
          WHERE event IN ('input.refused', 'limit.hit') AND substr(created_at, 1, 10) >= ?`,
    args: [since],
  });
  let refused = 0;
  for (const e of events.rows) {
    const b = at(String(e.created_at));
    if (e.event === "input.refused") {
      refused++;
      if (b) b.refused++;
    } else if (e.route === "runs" && b) b.limited++;
  }

  // Tokens, cost and credits per bucket; tool calls by provider.
  const usage = await db.execute({
    sql: `SELECT substr(created_at, 1, 10) AS day, provider, kind,
            COALESCE(SUM(input_tokens), 0) AS i, COALESCE(SUM(output_tokens), 0) AS o, COALESCE(SUM(cost_usd), 0) AS c,
            COALESCE(SUM(credits), 0) AS cr, COUNT(*) AS n, SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS f
          FROM usage_events WHERE substr(created_at, 1, 10) >= ? GROUP BY day, provider, kind`,
    args: [since],
  });
  const tools = new Map<string, ToolCalls>();
  for (const u of usage.rows) {
    const b = at(String(u.day));
    if (b) {
      b.inputTokens += Number(u.i);
      b.outputTokens += Number(u.o);
      b.costUsd += Number(u.c);
      if (u.provider === "firecrawl") b.firecrawlCredits += Number(u.cr);
      if (u.provider === "tavily") b.tavilyCredits += Number(u.cr);
    }
    const kind = String(u.kind) as ToolCalls["kind"];
    // A cache hit is recorded as "<provider> (cache)": counted with its provider, apart from real calls.
    const raw = String(u.provider);
    const cached = raw.endsWith(" (cache)");
    const provider = kind === "model" ? "model" : raw.replace(/ \(cache\)$/, "");
    const key = `${provider}:${kind}`;
    const t = tools.get(key) ?? { provider, kind, calls: 0, failed: 0, cached: 0 };
    if (cached) t.cached += Number(u.n);
    else {
      t.calls += Number(u.n);
      t.failed += Number(u.f);
    }
    tools.set(key, t);
  }
  for (const b of buckets) {
    b.costUsd = round(b.costUsd);
    b.firecrawlCredits = round(b.firecrawlCredits, 2);
    b.tavilyCredits = round(b.tavilyCredits, 2);
  }

  const one = async (sql: string) => Number((await db.execute({ sql, args: [since] })).rows[0]?.n ?? 0);
  const questions = await one(`SELECT COUNT(*) AS n FROM questions q JOIN runs r ON r.id = q.run_id WHERE r.user_id IS NOT NULL AND substr(q.created_at, 1, 10) >= ?`);
  const savedReports = await one(`SELECT COUNT(*) AS n FROM reports p JOIN runs r ON r.id = p.run_id WHERE r.user_id IS NOT NULL AND substr(r.created_at, 1, 10) >= ?`);
  const sources = await one(
    `SELECT COUNT(*) AS n FROM sources s JOIN reports p ON p.run_id = s.run_id JOIN runs r ON r.id = s.run_id WHERE r.user_id IS NOT NULL AND substr(r.created_at, 1, 10) >= ?`,
  );
  const activeAccounts = await one(`SELECT COUNT(DISTINCT user_id) AS n FROM runs WHERE user_id IS NOT NULL AND substr(created_at, 1, 10) >= ?`);

  // Failed runs (their saved message) and other recorded errors, newest first.
  const failedRuns = await db.execute({
    sql: `SELECT r.id, c.error, c.updated_at FROM runs r JOIN run_controls c ON c.run_id = r.id
          WHERE r.user_id IS NOT NULL AND r.status = 'failed' AND c.error IS NOT NULL AND substr(r.created_at, 1, 10) >= ?`,
    args: [since],
  });
  const otherErrors = await db.execute({
    sql: `SELECT created_at, message FROM app_events WHERE level = 'error' AND event NOT IN ('run.failed', 'run.interrupted') AND substr(created_at, 1, 10) >= ?`,
    args: [since],
  });
  const errors: DashboardError[] = [
    ...failedRuns.rows.map((r) => ({ at: String(r.updated_at), message: String(r.error), runId: String(r.id) })),
    ...otherErrors.rows.map((e) => ({ at: String(e.created_at), message: String(e.message), runId: null })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 10);

  const tokens = buckets.reduce((s, b) => s + b.inputTokens + b.outputTokens, 0);
  return {
    range,
    bucket: weekly ? "week" : "day",
    buckets,
    kpi: {
      runs: runs.rows.length,
      finishedPct: ended > 0 ? Math.round((finished / ended) * 100) : null,
      medianMinutes: allMinutes.length ? round(percentile(allMinutes, 50)!, 2) : null,
      tokens,
      costUsd: round(buckets.reduce((s, b) => s + b.costUsd, 0)),
      questions,
    },
    output: { savedReports, sources, questions, activeAccounts },
    tools: [...tools.values()].sort((a, b) => b.calls - a.calls || b.cached - a.cached),
    inputCheck: { passed: runs.rows.length, refused },
    errors,
  };
}
