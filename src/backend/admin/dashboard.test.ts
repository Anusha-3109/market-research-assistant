import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dashboardStats, percentile, workingMs } from "@/backend/admin/dashboard";
import { Accounts } from "@/backend/auth/accounts";
import { openDatabase } from "@/backend/db";
import { recordEvent } from "@/backend/events";
import { setLogWriterForTests } from "@/backend/log";

const NOW = new Date("2026-12-03T12:00:00Z");

beforeEach(() => setLogWriterForTests({ out: () => undefined, err: () => undefined }));
afterEach(() => setLogWriterForTests(undefined));

async function setup() {
  const db = await openDatabase(":memory:");
  const owner = await new Accounts(db).signUp("owner@example.com", "correct horse battery", undefined);
  let n = 0;
  const run = (id: string, userId: string | null, status: string, at: string) =>
    db.execute({ sql: `INSERT INTO runs (id, mode, input_json, status, created_at, updated_at, user_id) VALUES (?, 'market', '{}', ?, ?, ?, ?)`, args: [id, status, at, at, userId] });
  const step = (runId: string, at: string, o: { kind?: string; provider?: string; input?: number; output?: number; cost?: number; credits?: number; status?: string } = {}) =>
    db.execute({
      sql: `INSERT INTO usage_events (id, run_id, step, kind, provider, input_tokens, output_tokens, credits, cost_usd, cost_source, latency_ms, status, created_at)
            VALUES (?, ?, 'x', ?, ?, ?, ?, ?, ?, 'reported', 1, ?, ?)`,
      args: [`u${n++}`, runId, o.kind ?? "model", o.provider ?? "openrouter", o.input ?? null, o.output ?? null, o.credits ?? null, o.cost ?? null, o.status ?? "ok", at],
    });
  return { db, owner, run, step };
}

describe("run time", () => {
  it("counts the time between steps, leaving out a pause for review", () => {
    expect(workingMs("2026-12-03T10:00:00Z", ["2026-12-03T10:01:00Z", "2026-12-03T10:02:30Z", "2026-12-03T10:30:00Z", "2026-12-03T10:31:00Z"])).toBe(3.5 * 60_000);
    expect(workingMs("2026-12-03T10:00:00Z", [])).toBe(0);
  });

  it("uses nearest-rank percentiles", () => {
    expect(percentile([1, 2, 3, 4], 50)).toBe(2);
    expect(percentile([1, 2, 3, 4], 95)).toBe(4);
    expect(percentile([], 50)).toBeNull();
  });
});

describe("the owner's dashboard", () => {
  it("counts runs by outcome, refused input and limits, run time, tokens, cost, credits and tool calls", async () => {
    const { db, owner, run, step } = await setup();
    await run("r1", owner.id, "done", "2026-12-03T09:00:00Z");
    await step("r1", "2026-12-03T09:02:00Z", { input: 1000, output: 100, cost: 0.05 });
    await step("r1", "2026-12-03T09:03:00Z", { kind: "search", provider: "firecrawl", credits: 2 });
    await step("r1", "2026-12-03T09:04:00Z", { kind: "page_read", provider: "firecrawl", credits: 1, status: "error" });
    await step("r1", "2026-12-03T09:04:30Z", { kind: "page_read", provider: "tavily", credits: 1 });
    await step("r1", "2026-12-03T09:04:40Z", { kind: "search", provider: "firecrawl (cache)" });
    await run("r2", owner.id, "failed", "2026-12-02T09:00:00Z");
    await db.execute(`INSERT INTO run_controls (run_id, stop_requested, error, updated_at) VALUES ('r2', 0, 'The model did not answer.', '2026-12-02T09:05:00Z')`);
    await run("r3", owner.id, "stopped", "2026-12-02T10:00:00Z");
    await run("r-old", owner.id, "done", "2026-10-01T09:00:00Z"); // outside 30 days
    await run("r-eval", null, "done", "2026-12-03T08:00:00Z"); // a script's run: not an account's
    await step("r-eval", "2026-12-03T08:01:00Z", { input: 500, output: 50, cost: 0.02 });
    await db.execute(`INSERT INTO reports (run_id, schema_version, report_json, created_at, updated_at) VALUES ('r1', 1, '{}', '2026-12-03T09:10:00Z', '2026-12-03T09:10:00Z')`);
    await db.execute(`INSERT INTO sources (run_id, id, url, type, official, source_json) VALUES ('r1', 'S1', 'https://a.test', 'company_site', 1, '{}'), ('r1', 'S2', 'https://b.test', 'news', 0, '{}')`);
    await db.execute(`INSERT INTO questions (id, run_id, question, answer_json, created_at) VALUES ('q1', 'r1', 'Prices?', '{}', '2026-12-03T09:20:00Z')`);
    await recordEvent(db, { level: "info", event: "input.refused", message: "x", detail: { route: "runs" } }, new Date("2026-12-03T08:30:00Z"));
    await recordEvent(db, { level: "warn", event: "limit.hit", message: "x", detail: { route: "runs" } }, new Date("2026-12-03T08:40:00Z"));
    await recordEvent(db, { level: "warn", event: "limit.hit", message: "x", detail: { route: "ask" } }, new Date("2026-12-03T08:41:00Z")); // a question, not a run
    await recordEvent(db, { level: "error", event: "api.error", message: "TypeError: boom" }, new Date("2026-12-03T11:00:00Z"));

    const d = await dashboardStats(db, 30, NOW);
    expect(d.bucket).toBe("day");
    expect(d.buckets).toHaveLength(30);
    const today = d.buckets.at(-1)!;
    const yesterday = d.buckets.at(-2)!;
    expect(today).toMatchObject({ start: "2026-12-03", finished: 1, refused: 1, limited: 1, failed: 0, inputTokens: 1500, outputTokens: 150, costUsd: 0.07, firecrawlCredits: 3, tavilyCredits: 1 });
    expect(today.p50Minutes).toBe(4.67); // 4 min 40 s: every gap is under the pause limit
    expect(yesterday).toMatchObject({ failed: 1, stopped: 1, finished: 0 });
    expect(d.kpi).toMatchObject({ runs: 3, finishedPct: 33, tokens: 1650, costUsd: 0.07, questions: 1 });
    expect(d.output).toEqual({ savedReports: 1, sources: 2, questions: 1, activeAccounts: 1 });
    expect(d.inputCheck).toEqual({ passed: 3, refused: 1 });
    // A cache hit counts with its provider, apart from the calls.
    expect(d.tools).toEqual([
      { provider: "model", kind: "model", calls: 2, failed: 0, cached: 0 },
      { provider: "firecrawl", kind: "search", calls: 1, failed: 0, cached: 1 },
      { provider: "firecrawl", kind: "page_read", calls: 1, failed: 1, cached: 0 },
      { provider: "tavily", kind: "page_read", calls: 1, failed: 0, cached: 0 },
    ]);
    expect(d.errors).toEqual([
      { at: "2026-12-03T11:00:00.000Z", message: "TypeError: boom", runId: null },
      { at: "2026-12-02T09:05:00Z", message: "The model did not answer.", runId: "r2" },
    ]);
  });

  it("works out run time per day without counting review pauses", async () => {
    const { db, owner, run, step } = await setup();
    await run("r1", owner.id, "done", "2026-12-03T09:00:00Z");
    for (const at of ["09:01:00", "09:02:00", "09:03:00", "09:40:00", "09:41:00"]) await step("r1", `2026-12-03T${at}Z`);
    await run("r2", owner.id, "done", "2026-12-03T10:00:00Z");
    for (const at of ["10:02:00", "10:04:00", "10:06:00"]) await step("r2", `2026-12-03T${at}Z`);
    const d = await dashboardStats(db, 7, NOW);
    expect(d.buckets.at(-1)).toMatchObject({ p50Minutes: 4, p95Minutes: 6 });
    expect(d.kpi.medianMinutes).toBe(4);
  });

  it("shows a year by week, and nothing breaks without data", async () => {
    const { db } = await setup();
    const d = await dashboardStats(db, 365, NOW);
    expect(d.bucket).toBe("week");
    expect(d.buckets).toHaveLength(53);
    expect(d.buckets[0].start).toBe("2025-12-04");
    expect(d.kpi).toEqual({ runs: 0, finishedPct: null, medianMinutes: null, tokens: 0, costUsd: 0, questions: 0 });
    expect(d.errors).toEqual([]);
  });
});
