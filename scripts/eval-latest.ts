/**
 * One results page from the latest saved run of each case, across rounds
 * (for example after a case was run again on its own). Runs no research.
 *
 *   npm run eval:latest -- final-2026-12-01
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getConfig } from "@/backend/config";
import { loadCases, scoreRun, type CaseRun } from "@/backend/eval/run";
import { markdownTable, resultRow, resultsMarkdown, totals } from "@/backend/eval/summary";

async function main() {
  const name = process.argv[2] ?? `latest-${new Date().toISOString().slice(0, 10)}`;
  const cases = loadCases();
  const rounds = readdirSync(path.join("data", "eval")).sort().reverse();
  const runs: CaseRun[] = [];
  for (const c of cases) {
    const round = rounds.find((r) => readdirSync(path.join("data", "eval", r)).some((f) => f.startsWith(`${c.id}-`)));
    if (!round) continue;
    const file = readdirSync(path.join("data", "eval", round)).filter((f) => f.startsWith(`${c.id}-`)).sort().at(-1)!;
    const saved = JSON.parse(readFileSync(path.join("data", "eval", round, file), "utf8")) as CaseRun & { texts: Record<string, string> };
    runs.push({ ...saved, keyStatus: c.keyStatus, scores: { ...scoreRun(c, saved.report, saved.answers, new Map(Object.entries(saved.texts ?? {}))), figures: saved.scores.figures } });
  }
  const model = getConfig().OPENROUTER_MODEL;
  writeFileSync(path.join("eval", "results", `${name}.md`), resultsMarkdown(name, model, runs));
  writeFileSync(path.join("eval", "results", `${name}.json`), JSON.stringify({ name, model, totals: totals(runs), runs: runs.map((r) => ({ ...r, report: undefined, answers: undefined, texts: undefined })) }, null, 1));
  console.log(`${markdownTable(runs.map(resultRow))}\n\nWritten: eval/results/${name}.md`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
