/**
 * Easy 1: an LLM critique of Markavi from three sides (usability, security, prompt
 * engineering). Sends a fixed list of source files to an OpenAI model through
 * OpenRouter, one call per side, and saves the findings to docs/critique/<date>.json.
 * The verdict on each finding (agree and fixed, already handled, disagree) is written
 * by a person in docs/llm-critique.md.
 *
 * Never sends .env.local or data/: only the files listed below. Stops before sending
 * anything if the bundle contains a key or a real email address.
 *
 *   npm run critique                       (about $0.05; GPT-5.4 mini)
 *   npm run critique -- --model openai/gpt-4.1-mini
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getConfig } from "@/backend/config";
import { ABOUT, bundle, findingsSchema, secretsIn, SIDES, systemFor, type Side } from "@/backend/critique";
import { getDatabase } from "@/backend/db";
import { createChatModel } from "@/backend/llm";
import { getModelPrice, usageFromMessage } from "@/backend/usage/cost";
import { UsageRecorder } from "@/backend/usage/recorder";

const ROOT = process.cwd();

async function main() {
  const at = process.argv.indexOf("--model");
  const model = at > 0 ? process.argv[at + 1] : "openai/gpt-5.4-mini";
  const config = getConfig();
  const sides = Object.keys(SIDES) as Side[];

  // Check every bundle before anything is sent.
  const bundles = Object.fromEntries(sides.map((s) => [s, bundle(s)])) as Record<Side, string>;
  for (const side of sides) {
    const found = secretsIn(bundles[side]);
    if (found.length) throw new Error(`Nothing sent: the ${side} files contain ${found.join(", ")}.`);
  }

  const recorder = new UsageRecorder(await getDatabase());
  const runId = `critique-${randomUUID()}`;
  const price = await getModelPrice(model, config.OPENROUTER_BASE_URL);
  const results: Record<string, unknown> = {};
  let cost = 0;
  for (const side of sides) {
    const chat = createChatModel({ model }, config).withStructuredOutput(findingsSchema as never, { name: `critique_${side}`, includeRaw: true });
    const { result, event } = await recorder.track(
      { runId, step: `critique_${side}`, kind: "model", provider: "openrouter", model },
      () =>
        chat.invoke([
          { role: "system", content: systemFor(side) },
          { role: "user", content: `About the app: ${ABOUT}\n\nThe files:\n\n${bundles[side]}` },
        ]) as Promise<{ raw: Parameters<typeof usageFromMessage>[0]; parsed: unknown }>,
      async (r) => usageFromMessage(r.raw, price),
    );
    const parsed = findingsSchema.parse(result.parsed);
    cost += event.costUsd ?? 0;
    results[side] = { files: SIDES[side].files, tokens: { input: event.inputTokens, output: event.outputTokens }, costUsd: event.costUsd, ...parsed };
    console.log(`${side.padEnd(10)} ${parsed.findings.length} findings, ${event.inputTokens} + ${event.outputTokens} tokens, $${(event.costUsd ?? 0).toFixed(4)}`);
  }

  const date = new Date().toISOString().slice(0, 10);
  const out = path.join(ROOT, "docs", "critique", `${date}.json`);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ model, date, costUsd: Number(cost.toFixed(4)), ...results }, null, 2) + "\n");
  console.log(`Saved ${path.relative(ROOT, out)} (total $${cost.toFixed(4)}).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
