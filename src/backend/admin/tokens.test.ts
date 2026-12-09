import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { anthropicTokens } from "@/backend/admin/tokens";
import { openDatabase } from "@/backend/db";
import { setLogWriterForTests } from "@/backend/log";

const NOW = new Date("2026-12-03T12:00:00Z");

beforeEach(() => setLogWriterForTests({ out: () => undefined, err: () => undefined }));
afterEach(() => setLogWriterForTests(undefined));

async function setup() {
  const db = await openDatabase(":memory:");
  let n = 0;
  const call = (o: { provider?: string; kind?: string; model?: string | null; input: number; output: number; cost: number; at: string }) =>
    db.execute({
      sql: `INSERT INTO usage_events (id, run_id, step, kind, provider, model, input_tokens, output_tokens, cost_usd, cost_source, latency_ms, status, created_at)
            VALUES (?, 'run', 'step', ?, ?, ?, ?, ?, ?, 'reported', 1, 'ok', ?)`,
      args: [`e${++n}`, o.kind ?? "model", o.provider ?? "anthropic", o.model === undefined ? "anthropic/claude-sonnet-5-5" : o.model, o.input, o.output, o.cost, o.at],
    });
  return { db, call };
}

describe("anthropicTokens", () => {
  it("adds up Anthropic model calls per day and model, newest day first", async () => {
    const { db, call } = await setup();
    await call({ input: 1000, output: 100, cost: 0.01, at: "2026-12-03T09:00:00Z" });
    await call({ input: 2000, output: 200, cost: 0.02, at: "2026-12-03T10:00:00Z" });
    await call({ model: "anthropic/claude-haiku-5-5", input: 500, output: 50, cost: 0.001, at: "2026-12-03T11:00:00Z" });
    await call({ input: 300, output: 30, cost: 0.003, at: "2026-12-02T08:00:00Z" });

    const t = await anthropicTokens(db, 7, NOW);

    expect(t.days).toEqual([
      { day: "2026-12-03", model: "anthropic/claude-haiku-5-5", calls: 1, inputTokens: 500, outputTokens: 50, costUsd: 0.001 },
      { day: "2026-12-03", model: "anthropic/claude-sonnet-5-5", calls: 2, inputTokens: 3000, outputTokens: 300, costUsd: 0.03 },
      { day: "2026-12-02", model: "anthropic/claude-sonnet-5-5", calls: 1, inputTokens: 300, outputTokens: 30, costUsd: 0.003 },
    ]);
    expect(t.totals.calls).toBe(4);
    expect(t.totals.inputTokens).toBe(3800);
    expect(t.totals.outputTokens).toBe(380);
    expect(t.totals.costUsd).toBeCloseTo(0.034, 6);
  });

  it("leaves out other providers, search and page-read rows, and days before the range", async () => {
    const { db, call } = await setup();
    await call({ provider: "openrouter", input: 900, output: 90, cost: 0.09, at: "2026-12-03T09:00:00Z" });
    await call({ kind: "search", input: 0, output: 0, cost: 0.5, at: "2026-12-03T09:00:00Z" });
    await call({ input: 700, output: 70, cost: 0.007, at: "2026-11-01T09:00:00Z" });
    await call({ input: 100, output: 10, cost: 0.001, at: "2026-12-03T09:00:00Z" });

    const t = await anthropicTokens(db, 7, NOW);

    expect(t.totals).toEqual({ calls: 1, inputTokens: 100, outputTokens: 10, costUsd: 0.001 });
  });

  it("counts an unknown model as 'unknown' and returns zeros for an empty range", async () => {
    const { db, call } = await setup();
    await call({ model: null, input: 50, output: 5, cost: 0.0005, at: "2026-12-03T09:00:00Z" });

    const t = await anthropicTokens(db, 7, NOW);
    expect(t.days[0]).toMatchObject({ model: "unknown", calls: 1 });

    const empty = await anthropicTokens(await openDatabase(":memory:"), 30, NOW);
    expect(empty.days).toEqual([]);
    expect(empty.totals).toEqual({ calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 });
    expect(empty.since).toBe("2026-11-04");
  });
});
