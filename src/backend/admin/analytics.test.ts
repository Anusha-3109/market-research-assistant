import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { analyticsStats, countryOf, reportYield, TOP_COUNTRIES } from "@/backend/admin/analytics";
import { Accounts } from "@/backend/auth/accounts";
import { openDatabase } from "@/backend/db";
import { setLogWriterForTests } from "@/backend/log";

const NOW = new Date("2026-12-03T12:00:00Z");

beforeEach(() => setLogWriterForTests({ out: () => undefined, err: () => undefined }));
afterEach(() => setLogWriterForTests(undefined));

async function setup() {
  const db = await openDatabase(":memory:");
  const accounts = new Accounts(db);
  const owner = await accounts.signUp("owner@example.com", "correct horse battery", undefined);
  const other = { id: "another-account" }; // runs and ratings only need an account ID
  let n = 0;
  const run = (
    id: string,
    userId: string | null,
    at: string,
    o: { mode?: string; country?: string; model?: string | null; language?: string | null } = {},
  ) =>
    db.execute({
      sql: `INSERT INTO runs (id, mode, input_json, status, created_at, updated_at, user_id, model, language) VALUES (?, ?, ?, 'done', ?, ?, ?, ?, ?)`,
      args: [id, o.mode ?? "market", JSON.stringify(o.mode === "deep_dive" ? { company: "Acme" } : { product: "Tea", country: o.country ?? "Germany" }), at, at, userId, o.model ?? null, o.language ?? null],
    });
  const step = (runId: string, stepName: string, cost: number) =>
    db.execute({
      sql: `INSERT INTO usage_events (id, run_id, step, kind, provider, credits, cost_usd, cost_source, latency_ms, status, created_at)
            VALUES (?, ?, ?, 'model', 'openrouter', NULL, ?, 'reported', 1, 'ok', '2026-12-03T10:00:00Z')`,
      args: [`u${n++}`, runId, stepName, cost],
    });
  // A saved report keeps its sources in their own table, as the store does.
  const report = async (runId: string, body: object, sources = 0) => {
    await db.execute({
      sql: `INSERT INTO reports (run_id, schema_version, report_json, created_at, updated_at) VALUES (?, 1, ?, '2026-12-03T10:00:00Z', '2026-12-03T10:00:00Z')`,
      args: [runId, JSON.stringify(body)],
    });
    for (let i = 0; i < sources; i++)
      await db.execute({ sql: `INSERT INTO sources (run_id, id, url, type, official, source_json) VALUES (?, ?, 'https://a.test', 'news', 0, '{}')`, args: [runId, `S${i}`] });
  };
  const question = (runId: string) =>
    db.execute({ sql: `INSERT INTO questions (id, run_id, question, answer_json, created_at) VALUES (?, ?, 'Q?', '{}', '2026-12-03T10:00:00Z')`, args: [`q${n++}`, runId] });
  const rate = (userId: string, runId: string, target: string, up: boolean, at: string, o: { reasons?: string[]; model?: string } = {}) =>
    db.execute({
      sql: `INSERT INTO ratings (user_id, run_id, target, rating, reasons_json, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [userId, runId, target, up ? 1 : 0, JSON.stringify(o.reasons ?? []), o.model ?? null, at, at],
    });
  return { db, owner, other, run, step, report, question, rate };
}

const market = (prices: string[]) => ({ mode: "market", body: { prices: prices.map((status) => ({ status })) } });

describe("what a saved report yields", () => {
  it("counts prices found in market reports, and treats a broken report as empty", () => {
    expect(reportYield(JSON.stringify(market(["found", "not_found", "found"])))).toEqual({ pricesFound: 2, pricesLooked: 3 });
    expect(reportYield(JSON.stringify({ mode: "deep_dive", body: { prices: [{ status: "found" }] } }))).toEqual({ pricesFound: 0, pricesLooked: 0 });
    expect(reportYield("not json")).toEqual({ pricesFound: 0, pricesLooked: 0 });
  });

  it("names a country only when the checks know it, never the typed text", () => {
    expect(countryOf(JSON.stringify({ country: "germany" }))).toBe("Germany");
    expect(countryOf(JSON.stringify({ country: "My secret startup town" }))).toBe("other");
    expect(countryOf("{}")).toBe("other");
    expect(countryOf("broken")).toBe("other");
  });
});

describe("the owner's analytics", () => {
  it("is empty without runs or ratings", async () => {
    const { db } = await setup();
    const a = await analyticsStats(db, 30, NOW);
    expect(a.kpi).toEqual({ activeAccounts: 0, returningPct: null, costPerSavedUsd: null, thumbsUpPct: null });
    expect(a.funnel).toEqual({ started: 0, pastReview: 0, saved: 0, asked: 0, rated: 0 });
    expect(a.countries).toEqual([]);
    expect(a.models).toEqual([]);
    expect(a.reasons).toEqual([]);
  });

  it("follows runs through the funnel and works out cost, yield and ratings by model", async () => {
    const { db, owner, other, run, step, report, question, rate } = await setup();
    // Owner: two days, so returning. r1 saved, asked and rated; r2 stopped at the review; r3 past the review, not saved.
    await run("r1", owner.id, "2026-12-03T09:00:00Z", { country: "Germany", language: "de" });
    await step("r1", "plan_searches", 0.01);
    await step("r1", "read_prices", 0.03);
    await step("r1", "ask_report", 0.5); // Ask: left out of the report's cost
    await report("r1", market(["found", "found", "not_found", "not_found"]), 6);
    await question("r1");
    await rate(owner.id, "r1", "report", false, "2026-12-03T10:00:00Z", { reasons: ["missing_prices", "wrong_figure"] });
    await rate(owner.id, "r1", "a1", true, "2026-12-03T10:05:00Z");
    await run("r2", owner.id, "2026-12-01T09:00:00Z", { country: "Middle Earth" });
    await step("r2", "plan_searches", 0.01);
    await run("r3", owner.id, "2026-12-01T10:00:00Z", { country: "france" });
    await step("r3", "write_analysis", 0.02);
    // Another account, one day, another model, a deep-dive saved without cost records.
    await run("r4", other.id, "2026-12-02T09:00:00Z", { mode: "deep_dive", model: "openai/gpt-4o-mini" });
    await report("r4", { mode: "deep_dive", body: {} }, 2);
    await rate(other.id, "r4", "report", false, "2026-12-02T10:00:00Z", { reasons: ["wrong_figure"], model: "openai/gpt-4o-mini" });
    // Not counted: a script's run, a run before the range, a rating before the range.
    await run("r-eval", null, "2026-12-03T08:00:00Z");
    await report("r-eval", market(["found"]), 1);
    await run("r-old", owner.id, "2026-10-01T09:00:00Z");
    await rate(owner.id, "r-old", "report", true, "2026-10-01T10:00:00Z");

    const a = await analyticsStats(db, 30, NOW);
    expect(a.kpi).toEqual({ activeAccounts: 2, returningPct: 50, costPerSavedUsd: 0.04, thumbsUpPct: 33 });
    expect(a.funnel).toEqual({ started: 4, pastReview: 3, saved: 2, asked: 1, rated: 2 });
    expect(a.countries).toEqual([
      { key: "France", runs: 1, saved: 0 },
      { key: "Germany", runs: 1, saved: 1 },
      { key: "other", runs: 1, saved: 0 },
    ]);
    expect(a.modes).toEqual([
      { key: "market", runs: 3, saved: 1 },
      { key: "deep_dive", runs: 1, saved: 1 },
    ]);
    expect(a.languages).toEqual([
      { key: "en", runs: 3, saved: 1 },
      { key: "de", runs: 1, saved: 1 },
    ]);
    expect(a.models).toEqual([
      { model: "openai/gpt-4.1-mini", runs: 3, saved: 1, costPerSavedUsd: 0.04, pricesFoundPct: 50, sourcesPerReport: 6, ratings: 2, thumbsUpPct: 50 },
      { model: "openai/gpt-4o-mini", runs: 1, saved: 1, costPerSavedUsd: null, pricesFoundPct: null, sourcesPerReport: 2, ratings: 1, thumbsUpPct: 0 },
    ]);
    expect(a.ratings).toEqual({ reports: { up: 0, down: 2 }, answers: { up: 1, down: 0 } });
    expect(a.reasons).toEqual([
      { reason: "wrong_figure", count: 2 },
      { reason: "missing_prices", count: 1 },
    ]);
  });

  it("names at most the top countries and counts the rest as other", async () => {
    const { db, owner, run } = await setup();
    const names = ["Germany", "France", "Spain", "Italy", "Netherlands", "Austria", "Belgium", "Poland", "Sweden", "Denmark"];
    for (const [i, country] of names.entries()) await run(`r${i}`, owner.id, "2026-12-03T09:00:00Z", { country });
    const a = await analyticsStats(db, 7, NOW);
    expect(a.countries).toHaveLength(TOP_COUNTRIES + 1);
    expect(a.countries.at(-1)).toEqual({ key: "other", runs: names.length - TOP_COUNTRIES, saved: 0 });
    expect(a.kpi.returningPct).toBe(0); // one account, one day
  });
});

describe("country names in the page's language", () => {
  it("translates a known country and keeps one without a web-address ending", async () => {
    const { countryNameIn } = await import("@/backend/agent/countries");
    expect(countryNameIn("Germany", "fr-FR")).toBe("Allemagne");
    expect(countryNameIn("United Kingdom", "de-DE")).toBe("Vereinigtes Königreich");
    expect(countryNameIn("Middle Earth", "de-DE")).toBe("Middle Earth");
  });
});
