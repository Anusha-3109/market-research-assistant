import type { Client } from "@libsql/client";
import { canonicalCountry } from "@/backend/agent/countries";
import { modelOfRun } from "@/backend/agent/models";
import { percentile, type Range } from "@/backend/admin/dashboard";
import { asLanguage } from "@/backend/i18n/languages";
import { ASK_STEP } from "@/backend/usage/breakdown";

/**
 * The owner's Analytics (Settings, Admin): whether accounts come back, where
 * runs drop out, what is researched, cost per saved report and quality by
 * model. Only accounts' runs started in the range count (not scripts or the
 * evaluation); ratings count when they were given (or last changed) in the range. Worked out
 * from what the app already saves: no extra tracking. Never shows what
 * someone typed: a country is named only when the checks know it, and
 * products and companies are not shown at all. Days are UTC.
 */

/** Model steps that only happen after the user approved the competitor review (market and deep-dive). */
export const AFTER_REVIEW_STEPS = ["read_prices", "market_figures", "write_analysis", "classify_added_company", "openings_and_risks"] as const;

/** At most this many countries are named; the rest are counted as "other". */
export const TOP_COUNTRIES = 8;

export interface Funnel {
  started: number;
  /** Got past the competitor review (a later step ran, or the report was saved). */
  pastReview: number;
  saved: number;
  /** Saved reports someone asked a question about. */
  asked: number;
  /** Runs with a rating of the report or of an answer. */
  rated: number;
}

export interface Group {
  /** A country's English name, "other", a mode or a language code. */
  key: string;
  runs: number;
  saved: number;
}

export interface ModelQuality {
  model: string;
  runs: number;
  saved: number;
  /** Median model cost of a saved report (research only, Ask left out); null without one. */
  costPerSavedUsd: number | null;
  /** Prices found of the prices looked for, in saved market reports; null without one. */
  pricesFoundPct: number | null;
  /** Average sources per saved report; null without one. */
  sourcesPerReport: number | null;
  ratings: number;
  /** Thumbs up of the ratings; null without one. */
  thumbsUpPct: number | null;
}

export interface Analytics {
  range: Range;
  kpi: {
    activeAccounts: number;
    /** Of the active accounts, the share that ran research on two or more days; null without one. */
    returningPct: number | null;
    costPerSavedUsd: number | null;
    thumbsUpPct: number | null;
  };
  funnel: Funnel;
  countries: Group[];
  modes: Group[];
  languages: Group[];
  models: ModelQuality[];
  ratings: { reports: { up: number; down: number }; answers: { up: number; down: number } };
  /** Thumbs-down reasons, most given first. */
  reasons: { reason: string; count: number }[];
}

const DAY_MS = 86_400_000;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);
const round = (n: number, places = 4) => Math.round(n * 10 ** places) / 10 ** places;
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const m = percentile(sorted, 50);
  return m === null ? null : round(m);
};

/** Runs a query for a list of run IDs in parts, so a year of runs stays under the database's limit on values. */
async function forRuns(db: Client, ids: string[], sql: (marks: string) => string, extra: (string | number)[] = []) {
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < ids.length; i += 400) {
    const part = ids.slice(i, i + 400);
    const result = await db.execute({ sql: sql(part.map(() => "?").join(",")), args: [...part, ...extra] });
    rows.push(...(result.rows as unknown as Record<string, unknown>[]));
  }
  return rows;
}

interface SavedReport {
  sources: number;
  pricesFound: number;
  pricesLooked: number;
}

/** Prices in a saved report (its sources are stored apart, in `sources`); a report that cannot be read counts as empty. */
export function reportYield(json: string): Omit<SavedReport, "sources"> {
  try {
    const report = JSON.parse(json) as { mode?: string; body?: { prices?: { status?: string }[] } };
    const prices = report.mode === "market" && Array.isArray(report.body?.prices) ? report.body.prices : [];
    return {
      pricesFound: prices.filter((p) => p?.status === "found").length,
      pricesLooked: prices.length,
    };
  } catch {
    return { pricesFound: 0, pricesLooked: 0 };
  }
}

/** A run's country for the table: the checks' name for a known country, else "other" (never the typed text). */
export function countryOf(inputJson: string): string {
  try {
    const country = (JSON.parse(inputJson) as { country?: unknown }).country;
    return typeof country === "string" ? (canonicalCountry(country) ?? "other") : "other";
  } catch {
    return "other";
  }
}

export async function analyticsStats(db: Client, range: Range, now: Date = new Date()): Promise<Analytics> {
  const since = new Date(now.getTime() - (range - 1) * DAY_MS).toISOString().slice(0, 10);

  const runRows = (
    await db.execute({
      sql: `SELECT id, mode, input_json, created_at, user_id, model, language FROM runs WHERE user_id IS NOT NULL AND substr(created_at, 1, 10) >= ?`,
      args: [since],
    })
  ).rows;
  const runs = runRows.map((r) => ({
    id: String(r.id),
    mode: String(r.mode),
    country: r.mode === "market" ? countryOf(String(r.input_json)) : null,
    day: String(r.created_at).slice(0, 10),
    userId: String(r.user_id),
    model: modelOfRun(r.model == null ? null : String(r.model)),
    language: asLanguage(r.language),
  }));
  const ids = runs.map((r) => r.id);

  const sourceCount = new Map<string, number>();
  for (const row of await forRuns(db, ids, (m) => `SELECT run_id, COUNT(*) AS n FROM sources WHERE run_id IN (${m}) GROUP BY run_id`)) {
    sourceCount.set(String(row.run_id), Number(row.n));
  }
  const reports = new Map<string, SavedReport>();
  for (const row of await forRuns(db, ids, (m) => `SELECT run_id, report_json FROM reports WHERE run_id IN (${m})`)) {
    const id = String(row.run_id);
    reports.set(id, { ...reportYield(String(row.report_json)), sources: sourceCount.get(id) ?? 0 });
  }
  const asked = new Set((await forRuns(db, ids, (m) => `SELECT DISTINCT run_id FROM questions WHERE run_id IN (${m})`)).map((r) => String(r.run_id)));
  const pastReview = new Set(
    (
      await forRuns(
        db,
        ids,
        (m) => `SELECT DISTINCT run_id FROM usage_events WHERE run_id IN (${m}) AND step IN (${AFTER_REVIEW_STEPS.map(() => "?").join(",")})`,
        [...AFTER_REVIEW_STEPS],
      )
    ).map((r) => String(r.run_id)),
  );
  // Research cost per run; Ask's calls are recorded on the run too, and left out here.
  const cost = new Map<string, number>();
  for (const row of await forRuns(db, ids, (m) => `SELECT run_id, COALESCE(SUM(cost_usd), 0) AS c FROM usage_events WHERE run_id IN (${m}) AND step <> ? GROUP BY run_id`, [ASK_STEP])) {
    cost.set(String(row.run_id), Number(row.c));
  }
  const ratedRuns = new Set((await forRuns(db, ids, (m) => `SELECT DISTINCT run_id FROM ratings WHERE run_id IN (${m})`)).map((r) => String(r.run_id)));

  // Ratings given in the range, of any run (a report made earlier may be rated now).
  const ratingRows = (
    await db.execute({ sql: `SELECT target, rating, reasons_json, model FROM ratings WHERE substr(updated_at, 1, 10) >= ?`, args: [since] })
  ).rows.map((r) => ({ report: r.target === "report", up: Number(r.rating) === 1, reasons: String(r.reasons_json ?? "[]"), model: modelOfRun(r.model == null ? null : String(r.model)) }));

  // ---------------------------------------------------------------- accounts
  const daysByAccount = new Map<string, Set<string>>();
  for (const r of runs) daysByAccount.set(r.userId, (daysByAccount.get(r.userId) ?? new Set()).add(r.day));
  const returning = [...daysByAccount.values()].filter((days) => days.size >= 2).length;

  // ---------------------------------------------------------------- funnel
  const isSaved = (id: string) => reports.has(id);
  const funnel: Funnel = {
    started: runs.length,
    pastReview: runs.filter((r) => isSaved(r.id) || pastReview.has(r.id)).length,
    saved: runs.filter((r) => isSaved(r.id)).length,
    asked: runs.filter((r) => isSaved(r.id) && asked.has(r.id)).length,
    rated: runs.filter((r) => isSaved(r.id) && ratedRuns.has(r.id)).length,
  };

  // ---------------------------------------------------------------- groups
  const group = (keyOf: (r: (typeof runs)[number]) => string | null) => {
    const map = new Map<string, Group>();
    for (const r of runs) {
      const key = keyOf(r);
      if (key === null) continue;
      const g = map.get(key) ?? { key, runs: 0, saved: 0 };
      g.runs++;
      if (isSaved(r.id)) g.saved++;
      map.set(key, g);
    }
    return [...map.values()].sort((a, b) => b.runs - a.runs || a.key.localeCompare(b.key));
  };
  const allCountries = group((r) => r.country);
  const named = allCountries.filter((g) => g.key !== "other").slice(0, TOP_COUNTRIES);
  const rest = allCountries.filter((g) => !named.includes(g));
  const countries = rest.length
    ? [...named, { key: "other", runs: rest.reduce((s, g) => s + g.runs, 0), saved: rest.reduce((s, g) => s + g.saved, 0) }]
    : named;

  // ---------------------------------------------------------------- models
  const savedCost = (list: typeof runs) => list.filter((r) => isSaved(r.id) && (cost.get(r.id) ?? 0) > 0).map((r) => cost.get(r.id)!);
  const models: ModelQuality[] = [...new Set([...runs.map((r) => r.model), ...ratingRows.map((r) => r.model)])]
    .map((model) => {
      const mine = runs.filter((r) => r.model === model);
      const saved = mine.filter((r) => isSaved(r.id)).map((r) => reports.get(r.id)!);
      const looked = saved.reduce((s, x) => s + x.pricesLooked, 0);
      const rated = ratingRows.filter((r) => r.model === model);
      return {
        model,
        runs: mine.length,
        saved: saved.length,
        costPerSavedUsd: median(savedCost(mine)),
        pricesFoundPct: pct(saved.reduce((s, x) => s + x.pricesFound, 0), looked),
        sourcesPerReport: saved.length ? Math.round((saved.reduce((s, x) => s + x.sources, 0) / saved.length) * 10) / 10 : null,
        ratings: rated.length,
        thumbsUpPct: pct(rated.filter((r) => r.up).length, rated.length),
      };
    })
    .sort((a, b) => b.runs - a.runs || b.ratings - a.ratings);

  // ---------------------------------------------------------------- ratings
  const reasonCount = new Map<string, number>();
  for (const r of ratingRows.filter((x) => !x.up)) {
    let list: unknown = [];
    try {
      list = JSON.parse(r.reasons);
    } catch {
      list = [];
    }
    for (const reason of Array.isArray(list) ? list : []) if (typeof reason === "string") reasonCount.set(reason, (reasonCount.get(reason) ?? 0) + 1);
  }
  const side = (report: boolean) => {
    const list = ratingRows.filter((r) => r.report === report);
    return { up: list.filter((r) => r.up).length, down: list.filter((r) => !r.up).length };
  };

  return {
    range,
    kpi: {
      activeAccounts: daysByAccount.size,
      returningPct: pct(returning, daysByAccount.size),
      costPerSavedUsd: median(savedCost(runs)),
      thumbsUpPct: pct(ratingRows.filter((r) => r.up).length, ratingRows.length),
    },
    funnel,
    countries,
    modes: group((r) => r.mode),
    languages: group((r) => r.language),
    models,
    ratings: { reports: side(true), answers: side(false) },
    reasons: [...reasonCount.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
  };
}
