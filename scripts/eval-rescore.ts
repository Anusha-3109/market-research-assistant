/**
 * Scores the saved runs of an evaluation round again, against the current
 * answer keys, and judges market figures that were not judged yet. Runs no
 * research: only the figure judge makes small model calls.
 *
 *   npm run eval:rescore                    the latest round in data/eval
 *   npm run eval:rescore -- 2026-11-30T19-00-00
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getConfig } from "@/backend/config";
import { judgeRun, loadCases, scoreRun, type CaseRun } from "@/backend/eval/run";
import { markdownTable, resultRow, resultsMarkdown, totals } from "@/backend/eval/summary";

async function main() {
  const rounds = readdirSync(path.join("data", "eval")).sort();
  const stamp = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? rounds.at(-1);
  if (!stamp) throw new Error("No saved rounds in data/eval. Run npm run eval:live first.");
  const dir = path.join("data", "eval", stamp);
  const cases = new Map(loadCases().map((c) => [c.id, c]));
  const runs: CaseRun[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const saved = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as CaseRun & { texts: Record<string, string> };
    const c = cases.get(saved.caseId);
    if (!c) {
      console.log(`${file}: case ${saved.caseId} no longer exists, skipped`);
      continue;
    }
    const panel = saved.scores.figures && "judges" in saved.scores.figures;
    const figures = panel && !process.argv.includes("--rejudge") ? saved.scores.figures! : await judgeRun(saved.report);
    const run: CaseRun = { ...saved, keyStatus: c.keyStatus, scores: { ...scoreRun(c, saved.report, saved.answers, new Map(Object.entries(saved.texts ?? {}))), figures } };
    writeFileSync(path.join(dir, file), JSON.stringify({ ...run, texts: saved.texts }, null, 1));
    runs.push(run);
  }
  const model = getConfig().OPENROUTER_MODEL;
  writeFileSync(path.join("eval", "results", `${stamp}.md`), resultsMarkdown(stamp, model, runs));
  writeFileSync(
    path.join("eval", "results", `${stamp}.json`),
    JSON.stringify({ stamp, model, totals: totals(runs), runs: runs.map((r) => ({ ...r, report: undefined, answers: undefined, texts: undefined })) }, null, 1),
  );
  console.log(`${markdownTable(runs.map(resultRow))}\n\nWritten: eval/results/${stamp}.md`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
