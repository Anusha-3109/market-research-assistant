import { describe, expect, it } from "vitest";
import { openDatabase } from "@/backend/db";
import { checkModelsUsed, WrongModelError } from "@/backend/eval/run";

async function dbWith(calls: [runId: string, model: string][]) {
  const db = await openDatabase(":memory:");
  let n = 0;
  for (const [runId, model] of calls) {
    await db.execute({
      sql: `INSERT INTO usage_events (id, run_id, step, kind, provider, model, cost_source, latency_ms, status, created_at) VALUES (?, ?, 'x', 'model', 'openrouter', ?, 'reported', 1, 'ok', '2026-12-02T10:00:00Z')`,
      args: [`u${n++}`, runId, model],
    });
  }
  return db;
}

describe("the model check of an evaluation round", () => {
  it("passes when the run and its questions used the evaluated model", async () => {
    const db = await dbWith([["run-1", "mistralai/mistral-large-4-0"], ["ask:run-1", "mistralai/mistral-large-4-0"], ["run-other", "openai/gpt-4.1-mini"]]);
    await expect(checkModelsUsed(db, ["run-1", "ask:run-1"], "mistralai/mistral-large-4-0")).resolves.toBeUndefined();
  });

  it("stops the round, naming the other model, when any call used another model", async () => {
    const db = await dbWith([["run-1", "openai/gpt-4.1-mini"], ["ask:run-1", "google/gemini-3.8-flash"]]);
    const check = checkModelsUsed(db, ["run-1", "ask:run-1"], "google/gemini-3.8-flash");
    await expect(check).rejects.toBeInstanceOf(WrongModelError);
    await expect(checkModelsUsed(db, ["run-1"], "google/gemini-3.8-flash")).rejects.toThrow(/used openai\/gpt-4\.1-mini/);
  });
});
