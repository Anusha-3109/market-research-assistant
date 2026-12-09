/**
 * Regression check: compares a new evaluation round with the accepted one, so
 * a change cannot quietly break a task that passed before. Reads only the saved
 * files in eval/results: no model calls, no searches, no keys. Runs in CI.
 *
 *   npm run eval:compare                         newest round against the newest final-*.json
 *   npm run eval:compare -- final-2026-12-01 final-2026-12-03b
 *   npm run eval:compare -- --out                also writes eval/results/compare-<new>-vs-<base>.md
 *
 * Exit code 1 when an evidence rule (hard check) that passed before fails now,
 * or a case was not run. Changes in companies found, prices or Ask (soft checks)
 * are listed but do not fail: they vary with live web results.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { compareRounds, comparisonMarkdown, hasHardRegression, type SavedRound } from "@/backend/eval/regression";

const DIR = path.join("eval", "results");

function load(name: string): SavedRound {
  const file = name.endsWith(".json") ? name : `${name}.json`;
  const round = JSON.parse(readFileSync(path.join(DIR, path.basename(file)), "utf8")) as SavedRound;
  return { ...round, name: path.basename(file, ".json") };
}

function main() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const files = readdirSync(DIR).filter((f) => f.endsWith(".json") && !f.startsWith("compare-"));
  const finals = files.filter((f) => f.startsWith("final-")).sort();
  const rounds = files.filter((f) => /^\d{4}-\d{2}-\d{2}T/.test(f)).sort();
  const baseName = args[0] ?? finals.at(-1);
  const newName = args[1] ?? rounds.at(-1);
  if (!baseName || !newName) throw new Error("Need two saved rounds in eval/results (a final-*.json and a newer round).");

  const baseline = load(baseName);
  const candidate = load(newName);
  if (baseline.stamp === candidate.stamp) console.log(`Note: ${baseline.name} and ${candidate.name} are the same round (${candidate.stamp}).\n`);

  const comparison = compareRounds(baseline, candidate);
  const markdown = comparisonMarkdown(comparison);
  console.log(markdown);
  if (process.argv.includes("--out")) {
    const out = path.join(DIR, `compare-${candidate.name}-vs-${baseline.name}.md`);
    writeFileSync(out, markdown);
    console.log(`Written: ${out}`);
  }
  if (hasHardRegression(comparison)) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
