/**
 * DeepEval on Ask: scores the Ask answers an evaluation round saved, with
 * DeepEval in Python (eval/deepeval/score.py). Runs no research; without
 * --reask it asks nothing again. The DeepEval judge costs about $0.45–0.50 a run
 * (faithfulness reads all of a report's facts for every question).
 *
 *   npm run eval:deepeval                       the final round (newest final-*.json)
 *   npm run eval:deepeval -- final-2026-12-04
 *   npm run eval:deepeval -- --reask           ask the case questions again first (GPT-4.1 mini, about $0.01)
 *
 * Needs the Python environment once:
 *   python -m venv eval/deepeval/.venv
 *   eval/deepeval/.venv/Scripts/python -m pip install -r eval/deepeval/requirements.txt
 *
 * The answers and report facts sent to the scorer stay in data/deepeval/ (not
 * committed); the scores go to eval/results/deepeval/.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { askReport, type AskAnswer } from "@/backend/agent/ask";
import { DEFAULT_LIMITS, RunBudget } from "@/backend/agent/budget";
import { OpenRouterCaller } from "@/backend/agent/model";
import { getDatabase } from "@/backend/db";
import { UsageRecorder } from "@/backend/usage/recorder";
import { getConfig, requireSetting } from "@/backend/config";
import { loadCases, type CaseRun } from "@/backend/eval/run";
import { buildDeepEvalCases, deepEvalMarkdown, deepEvalRoundSchema, DEEPEVAL_JUDGE, DEEPEVAL_PASS, scorerOutputSchema, summariseDeepEval, type DeepEvalCase, type DeepEvalRound } from "@/backend/eval/deepeval";
import { roundFiles } from "@/backend/eval/results-page";
import type { Report } from "@/backend/report/schema";
import { getModelPrice } from "@/backend/usage/cost";

type Saved = CaseRun & { report: Report | null; answers: AskAnswer[] };

/** The saved runs (data/eval/<stamp>/*.json) of the round's run IDs. */
function savedRuns(runIds: Set<string>): Saved[] {
  const root = path.join("data", "eval");
  const found: Saved[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    const dir = path.join(root, entry.name);
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
      const run = JSON.parse(readFileSync(path.join(dir, f), "utf8")) as Saved;
      if (runIds.has(run.runId)) found.push(run);
    }
  }
  return found;
}

async function main() {
  const config = getConfig();
  const apiKey = requireSetting(config, "OPENROUTER_API_KEY");
  const python = path.join("eval", "deepeval", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  if (!existsSync(python)) throw new Error("No Python environment for DeepEval. Set it up once with the two commands at the top of scripts/deepeval-run.ts.");

  const finals = roundFiles(path.join("eval", "results")).filter((f) => path.basename(f).startsWith("final-"));
  const reask = process.argv.includes("--reask");
  const wanted = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const file = wanted ? path.join("eval", "results", `${wanted}.json`) : finals.at(-1);
  if (!file || !existsSync(file)) throw new Error(`No round ${wanted ?? "final-*"} in eval/results.`);
  const round = JSON.parse(readFileSync(file, "utf8")) as { model: string; runs: { runId: string }[] };
  const name = path.basename(file, ".json");

  const cases = new Map(loadCases().map((c) => [c.id, c]));
  const runs = savedRuns(new Set(round.runs.map((r) => r.runId)));
  if (runs.length < round.runs.length) throw new Error(`Found ${runs.length} of the round's ${round.runs.length} saved runs in data/eval.`);
  if (reask) {
    // New answers from today's Ask code on the same saved reports; the round's own answers stay as they were.
    const db = await getDatabase();
    for (const r of runs) {
      const c = cases.get(r.caseId);
      if (!c || !r.report) continue;
      const askId = `deepeval-ask:${r.runId}:${Date.now()}`;
      const model = new OpenRouterCaller(askId, new UsageRecorder(db), new RunBudget(db, askId, { ...DEFAULT_LIMITS, modelCalls: 30, costUsd: 0.1 }), config);
      r.answers = [];
      for (const q of c.questions) r.answers.push(await askReport(r.report, q.question, model));
      console.log(`  asked again: ${c.id} (${c.questions.length} questions)`);
    }
  }
  const testCases: DeepEvalCase[] = runs.flatMap((r) => {
    const c = cases.get(r.caseId);
    return c && r.report ? buildDeepEvalCases(r.caseId, c.questions, r.report, r.answers ?? []) : [];
  });
  if (!testCases.length) throw new Error("The round saved no Ask answers to score.");

  const price = await getModelPrice(DEEPEVAL_JUDGE, config.OPENROUTER_BASE_URL);
  const work = path.join("data", "deepeval");
  mkdirSync(work, { recursive: true });
  const tag = reask ? `${name}-reask` : name;
  const input = path.join(work, `${tag}-input.json`);
  const output = path.join(work, `${tag}-output.json`);
  writeFileSync(
    input,
    JSON.stringify({ judge: DEEPEVAL_JUDGE, baseUrl: config.OPENROUTER_BASE_URL, threshold: DEEPEVAL_PASS, pricePrompt: price?.prompt ?? null, priceCompletion: price?.completion ?? null, cases: testCases }, null, 1),
  );
  console.log(`Scoring ${testCases.length} Ask answers from ${name} with DeepEval (judge ${DEEPEVAL_JUDGE})…`);

  // Only what the scorer needs: the key for OpenRouter, nothing else from .env.local.
  const env = { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, OPENROUTER_API_KEY: apiKey, PYTHONIOENCODING: "utf-8", NODE_ENV: "production" } as NodeJS.ProcessEnv;
  const ran = spawnSync(python, [path.join("eval", "deepeval", "score.py"), input, output], { env, stdio: "inherit" });
  if (ran.status !== 0) throw new Error(`The DeepEval scorer stopped (exit ${ran.status ?? ran.signal}).`);

  const scored = scorerOutputSchema.parse(JSON.parse(readFileSync(output, "utf8")));
  const result: DeepEvalRound = deepEvalRoundSchema.parse({
    date: new Date().toISOString().slice(0, 10),
    round: name,
    ...(reask ? { reask: true } : {}),
    agentModel: round.model,
    judge: DEEPEVAL_JUDGE,
    deepevalVersion: scored.deepevalVersion,
    threshold: DEEPEVAL_PASS,
    costUsd: scored.costUsd,
    items: scored.items,
  });
  const titles = Object.fromEntries([...cases.values()].map((c) => [c.id, c.title]));
  const out = path.join("eval", "results", "deepeval");
  mkdirSync(out, { recursive: true });
  // A second run on the same day gets its own file (2026-12-04b), so earlier results are kept.
  let file2 = result.date;
  for (let n = 1; existsSync(path.join(out, `${file2}.json`)); n++) file2 = `${result.date}${String.fromCharCode(97 + n)}`;
  writeFileSync(path.join(out, `${file2}.json`), JSON.stringify(result, null, 1));
  writeFileSync(path.join(out, `${file2}.md`), deepEvalMarkdown(result, titles));

  const s = summariseDeepEval(result.items, result.threshold);
  console.log(
    [
      "",
      `Faithfulness ${s.metrics.faithfulness.average} (${s.metrics.faithfulness.passed}/${s.metrics.faithfulness.scored})`,
      `Answer relevancy ${s.metrics.answerRelevancy.average} (${s.metrics.answerRelevancy.passed}/${s.metrics.answerRelevancy.scored})`,
      `Contextual relevancy ${s.metrics.contextualRelevancy.average} (${s.metrics.contextualRelevancy.passed}/${s.metrics.contextualRelevancy.scored})`,
      `Not covered, said so: ${s.notCovered.saidSo}/${s.notCovered.asked}`,
      `Judge cost: ${result.costUsd === null ? "unknown" : `$${result.costUsd.toFixed(3)}`}`,
      `Written: eval/results/deepeval/${file2}.md`,
    ].join("\n"),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
