/**
 * Tries a few models through OpenRouter with a 5-token call each, to see which
 * ones this account's guardrail allows. Each call is recorded in the usage table.
 *
 *   npm run check:models -- anthropic/claude-sonnet-5.5 google/gemini-3.8-flash
 */
import { randomUUID } from "node:crypto";
import { getConfig } from "@/backend/config";
import { getDatabase } from "@/backend/db";
import { createChatModel } from "@/backend/llm";
import { getModelPrice, usageFromMessage } from "@/backend/usage/cost";
import { describeError, UsageRecorder } from "@/backend/usage/recorder";

async function main() {
  const models = process.argv.slice(2);
  if (!models.length) throw new Error("Name the models to try, e.g. npm run check:models -- anthropic/claude-sonnet-5.5");
  const config = getConfig();
  const recorder = new UsageRecorder(await getDatabase());
  const runId = `model-check-${randomUUID()}`;
  for (const model of models) {
    try {
      const { event } = await recorder.track(
        { runId, step: "model_check", kind: "model", provider: "openrouter", model },
        () => createChatModel({ model, maxTokens: 5 }, config).invoke("Reply with the single word OK."),
        async (message) => usageFromMessage(message, await getModelPrice(model, config.OPENROUTER_BASE_URL)),
      );
      console.log(`allowed   ${model.padEnd(36)} ${event.latencyMs} ms, $${(event.costUsd ?? 0).toFixed(5)}`);
    } catch (error) {
      const text = describeError(error);
      console.log(`${/guardrail/i.test(text) ? "blocked " : "failed  "}  ${model.padEnd(36)} ${text.split("\n")[0].slice(0, 120)}`);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
