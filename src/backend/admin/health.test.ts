import type { Client } from "@libsql/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkHealth, clearWarningsForTests } from "@/backend/admin/health";
import { clearServicesCacheForTests, servicesStatus, type CreditReaders } from "@/backend/admin/services";
import { loadConfig } from "@/backend/config";
import { openDatabase } from "@/backend/db";
import { listEvents } from "@/backend/events";
import { setLogWriterForTests } from "@/backend/log";

const NOW = new Date("2026-12-03T12:00:00Z");
const config = loadConfig({ OPENROUTER_API_KEY: "sk-or-test-12345678", FIRECRAWL_API_KEY: "fc-test-12345678", TAVILY_API_KEY: "tvly-test-12345678", K_REVISION: "markavi-next-00018" });
const readers = (firecrawl: number | null, tavily: number | null): CreditReaders => ({ firecrawl: async () => firecrawl, tavily: async () => tavily });

beforeEach(() => {
  clearServicesCacheForTests();
  clearWarningsForTests();
  setLogWriterForTests({ out: () => undefined, err: () => undefined });
});
afterEach(() => setLogWriterForTests(undefined));

const run = (db: Client, id: string, status: string, created: string, updated: string) =>
  db.execute({ sql: `INSERT INTO runs (id, mode, input_json, status, created_at, updated_at, user_id) VALUES (?, 'market', '{}', ?, ?, ?, 'u1')`, args: [id, status, created, updated] });

describe("the health check", () => {
  it("is healthy with no warnings when everything is fine", async () => {
    const db = await openDatabase(":memory:");
    const h = await checkHealth(db, config, { readers: readers(500, 900), now: () => NOW, upSeconds: () => 3600 });
    expect(h).toMatchObject({ ok: true, database: { ok: true }, stuckRuns: 0, slowRuns: 0, spendTodayUsd: 0, revision: "markavi-next-00018", upSeconds: 3600 });
    expect(h.services).toMatchObject({ firecrawl: { keySet: true, creditsLeft: 500 }, tavily: { creditsLeft: 900 }, openrouter: { keySet: true }, sec: { contactSet: false } });
    expect(JSON.stringify(h)).not.toMatch(/sk-or-test|fc-test|tvly-test/);
    expect(await listEvents(db)).toEqual([]);
  });

  it("warns once an hour about low credits, high spend, slow and stuck runs", async () => {
    const db = await openDatabase(":memory:");
    await run(db, "slow", "running", "2026-12-03T11:50:00Z", "2026-12-03T11:59:00Z"); // 10 min, still changing
    await run(db, "stuck", "running", "2026-12-03T11:00:00Z", "2026-12-03T11:30:00Z"); // no change for 30 min
    await db.execute(`INSERT INTO usage_events (id, run_id, step, kind, provider, cost_usd, cost_source, latency_ms, status, created_at) VALUES ('u', 'slow', 'x', 'model', 'openrouter', 3.5, 'reported', 1, 'ok', '2026-12-03T11:55:00Z')`);
    const h = await checkHealth(db, config, { readers: readers(40, 900), now: () => NOW });
    expect(h).toMatchObject({ ok: true, stuckRuns: 1, slowRuns: 1, spendTodayUsd: 3.5 });
    expect((await listEvents(db)).map((e) => e.event).sort()).toEqual(["credits.low", "run.slow", "run.stuck", "spend.high"]);
    await checkHealth(db, config, { readers: readers(40, 900), now: () => new Date(NOW.getTime() + 5 * 60_000) });
    expect(await listEvents(db)).toHaveLength(4); // not again within the hour
  });

  it("lets a stuck run be closed, and then does not count it", async () => {
    const db = await openDatabase(":memory:");
    await run(db, "stuck", "running", "2026-12-03T11:00:00Z", "2026-12-03T11:30:00Z");
    const settled: string[][] = [];
    const h = await checkHealth(db, config, {
      readers: readers(500, 900),
      now: () => NOW,
      settleStuck: async (ids) => {
        settled.push(ids);
        await db.execute(`UPDATE runs SET status = 'failed' WHERE id = 'stuck'`);
      },
    });
    expect(settled).toEqual([["stuck"]]);
    expect(h.stuckRuns).toBe(0);
    expect(await listEvents(db)).toEqual([]);
  });

  it("says down when the database does not answer", async () => {
    const broken = { execute: async () => Promise.reject(new Error("no database")) } as unknown as Client;
    const h = await checkHealth(broken, config, { readers: readers(500, 900), now: () => NOW });
    expect(h).toMatchObject({ ok: false, database: { ok: false }, services: null });
  });
});

describe("the data services", () => {
  it("show whether keys are set and the credits left, kept for 10 minutes", async () => {
    let calls = 0;
    const counting: CreditReaders = { firecrawl: async () => ++calls, tavily: async () => null };
    const first = await servicesStatus(config, counting, () => 0);
    expect(first.firecrawl).toEqual({ keySet: true, creditsLeft: 1, problem: null });
    await servicesStatus(config, counting, () => 9 * 60_000);
    expect(calls).toBe(1);
    await servicesStatus(config, counting, () => 11 * 60_000);
    expect(calls).toBe(2);
  });

  it("never pass on a key, also when a service fails with it in the message", async () => {
    const failing: CreditReaders = { firecrawl: async () => Promise.reject(new Error("bad key fc-test-12345678")), tavily: async () => Promise.reject(new Error("timed out")) };
    const s = await servicesStatus(config, failing, () => 0);
    expect(s.firecrawl).toEqual({ keySet: true, creditsLeft: null, problem: "no answer" });
    expect(s.tavily.problem).toBe("timed out");
    clearServicesCacheForTests();
    const none = await servicesStatus(loadConfig({}), failing, () => 0);
    expect(none.firecrawl).toEqual({ keySet: false, creditsLeft: null, problem: null });
    expect(none.openrouter.keySet).toBe(false);
  });
});
