/**
 * Runs the evaluation cases for real and scores them.
 *
 *   npm run eval:live                       every case once
 *   npm run eval:live -- --case meeting-de  one case (its id, or part of it)
 *   npm run eval:live -- --repeat 3         each case three times (later runs mostly use the 24 h page cache)
 *
 * Each market run costs about $0.01 of model calls and up to about 30
 * Firecrawl credits; a deep-dive uses SEC (free) and a few credits for news.
 *
 * Writes:
 *   eval/results/<time>.md and .json   scores, cost and time per run (committed)
 *   data/eval/<time>/<case>-<n>.json    the report, the answers and the text read (local only)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { awaitAllCallbacks } from "@langchain/core/callbacks/promises";
import { getConfig, prepareTracing } from "@/backend/config";
import { loadCases, runCase, WrongModelError, type CaseRun } from "@/backend/eval/run";
import { markdownTable, resultRow, resultsMarkdown, totals } from "@/backend/eval/summary";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const repeat = Math.max(1, Number(flag("--repeat") ?? 1));
const only = flag("--case");

async function main() {
  const tracing = prepareTracing(getConfig());
  const cases = loadCases().filter((c) => !only || c.id.includes(only));
  if (!cases.length) throw new Error(`No case matches "${only}".`);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const localDir = path.join("data", "eval", stamp);
  mkdirSync(localDir, { recursive: true });
  mkdirSync(path.join("eval", "results"), { recursive: true });
  console.log(`${cases.length} case(s) × ${repeat}; tracing ${tracing ? "on" : "off"}`);

  const runs: CaseRun[] = [];
  for (const c of cases) {
    for (let n = 1; n <= repeat; n++) {
      console.log(`\n${c.id} (${n}/${repeat}): ${c.title}`);
      try {
        const { run, texts } = await runCase(c, console.log);
        runs.push(run);
        writeFileSync(path.join(localDir, `${c.id}-${n}.json`), JSON.stringify({ ...run, texts: Object.fromEntries(texts) }, null, 1));
        console.log(`  ${run.status}${run.error ? `: ${run.error}` : ""} in ${run.seconds} s, $${run.usage.costUsd.toFixed(3)}`);
      } catch (error) {
        // A round that used the wrong model is stopped, and no results are written for it.
        if (error instanceof WrongModelError) throw error;
        console.error(`  failed to run: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  const t = totals(runs);
  const md = resultsMarkdown(stamp, getConfig().OPENROUTER_MODEL, runs);
  writeFileSync(path.join("eval", "results", `${stamp}.md`), md);
  writeFileSync(
    path.join("eval", "results", `${stamp}.json`),
    JSON.stringify({ stamp, model: getConfig().OPENROUTER_MODEL, totals: t, runs: runs.map((r) => ({ ...r, report: undefined, answers: undefined, texts: undefined })) }, null, 1),
  );
  console.log(`\n${markdownTable(runs.map(resultRow))}\n\nWritten: eval/results/${stamp}.md (local details in ${localDir})`);
  await awaitAllCallbacks();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
