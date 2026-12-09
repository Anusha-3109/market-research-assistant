import type { CaseRun } from "@/backend/eval/run";

/**
 * Regression check between two saved evaluation rounds (eval/results/*.json).
 *
 * Every case is turned into named checks. A check that passed in the baseline
 * round and fails in the new round is a regression.
 *
 * - **Hard** checks are the evidence rules that code guarantees: the run
 *   finishes, no wrong company, no guessed customer name, every quote found
 *   again, revenue right, relationship labels right, one-off revenue kept
 *   apart. A hard regression fails the comparison (exit code 1 in the script).
 * - **Soft** checks are the measures that vary from run to run with live web
 *   results: each company found, each relationship found, each Ask question,
 *   prices right. A soft regression is listed to look at, but does not fail.
 */

/** A run as saved in eval/results: the scores, without report, answers or texts. */
export type SavedRun = Pick<CaseRun, "caseId" | "keyStatus" | "status" | "scores">;

export interface SavedRound {
  name?: string;
  stamp: string;
  model: string;
  runs: SavedRun[];
}

export type Level = "hard" | "soft";

export interface Check {
  id: string;
  level: Level;
  pass: boolean;
}

export interface CheckChange {
  caseId: string;
  id: string;
  level: Level;
}

export interface Comparison {
  baseline: string;
  candidate: string;
  /** Passed in the baseline, fails now. */
  regressions: CheckChange[];
  /** Failed in the baseline, passes now. */
  fixed: CheckChange[];
  /** Cases in the baseline that the new round did not run. */
  missingCases: string[];
  /** Checks that pass in both rounds. */
  stillPassing: number;
  /** Checks that fail in both rounds. */
  stillFailing: number;
}

/** "\"What does tl;dv cost?\": said not covered" -> "What does tl;dv cost?" */
function askQuestion(problem: string): string {
  return problem.match(/^"(.+?)"/)?.[1] ?? problem;
}

/**
 * The checks of one case. `universe` adds soft checks that only one round can
 * show as failing (a relationship or Ask question missed in the other round):
 * where this run does not list them as missed, they pass.
 */
export function caseChecks(run: SavedRun, universe: { relationships: string[]; questions: string[] }): Check[] {
  const checks: Check[] = [];
  const hard = (id: string, pass: boolean) => checks.push({ id, level: "hard", pass });
  const soft = (id: string, pass: boolean) => checks.push({ id, level: "soft", pass });
  const { integrity, market, deepDive, ask } = run.scores;

  hard("run finishes", run.status === "done");
  if (integrity) hard("every quote found again in the text read", integrity.quotes.found === integrity.quotes.checked);
  if (market) {
    hard("no wrong company included", market.wrong.length === 0);
    for (const name of market.found) soft(`finds ${name}`, true);
    for (const name of market.missed) soft(`finds ${name}`, false);
    if (market.prices.expected) soft("every price right", market.prices.correct === market.prices.expected);
  }
  if (deepDive) {
    hard("no guessed customer name", deepDive.guessedNames.length === 0);
    if (deepDive.revenue.expected) hard("every revenue figure right", deepDive.revenue.correct === deepDive.revenue.expected);
    if (deepDive.relationships.found) hard("every relationship label right", deepDive.relationships.labelCorrect === deepDive.relationships.found);
    if (deepDive.oneOffSeparated !== null && deepDive.oneOffSeparated !== undefined) hard("one-off revenue kept apart", deepDive.oneOffSeparated);
    const missed = new Set(deepDive.relationships.missing);
    for (const name of universe.relationships) soft(`finds relationship ${name}`, !missed.has(name));
  }
  if (ask) {
    const wrong = new Set(ask.problems.map(askQuestion));
    for (const q of universe.questions) soft(`Ask: ${q}`, !wrong.has(q));
  }
  return checks;
}

export function compareRounds(baseline: SavedRound, candidate: SavedRound): Comparison {
  const result: Comparison = {
    baseline: baseline.name ?? baseline.stamp,
    candidate: candidate.name ?? candidate.stamp,
    regressions: [],
    fixed: [],
    missingCases: [],
    stillPassing: 0,
    stillFailing: 0,
  };
  const newRuns = new Map(candidate.runs.map((r) => [r.caseId, r]));
  for (const before of baseline.runs) {
    // A draft key is not checked by a person, so its scores are not trusted for a verdict.
    if (before.keyStatus !== "checked") continue;
    const after = newRuns.get(before.caseId);
    if (!after) {
      result.missingCases.push(before.caseId);
      continue;
    }
    const universe = {
      relationships: [...new Set([...(before.scores.deepDive?.relationships.missing ?? []), ...(after.scores.deepDive?.relationships.missing ?? [])])],
      questions: [...new Set([...(before.scores.ask?.problems ?? []), ...(after.scores.ask?.problems ?? [])].map(askQuestion))],
    };
    const was = new Map(caseChecks(before, universe).map((c) => [c.id, c]));
    for (const now of caseChecks(after, universe)) {
      const old = was.get(now.id);
      if (!old) continue; // measured in one round only: nothing to compare
      const change = { caseId: before.caseId, id: now.id, level: now.level };
      if (old.pass && !now.pass) result.regressions.push(change);
      else if (!old.pass && now.pass) result.fixed.push(change);
      else if (now.pass) result.stillPassing++;
      else result.stillFailing++;
    }
  }
  return result;
}

/** True when the new round broke an evidence rule, or skipped a case. */
export function hasHardRegression(c: Comparison): boolean {
  return c.missingCases.length > 0 || c.regressions.some((r) => r.level === "hard");
}

export function comparisonMarkdown(c: Comparison): string {
  const list = (items: CheckChange[]) => (items.length ? items.map((i) => `- ${i.caseId}: ${i.id}`) : ["- none"]);
  const hardReg = c.regressions.filter((r) => r.level === "hard");
  const softReg = c.regressions.filter((r) => r.level === "soft");
  return [
    `# Regression check: ${c.candidate} against ${c.baseline}`,
    "",
    `**Verdict:** ${hasHardRegression(c) ? "FAIL: an evidence rule that passed before fails now, or a case was not run" : "PASS: every evidence rule that passed before still passes"}.`,
    "",
    `Checks passing in both rounds: ${c.stillPassing}; failing in both: ${c.stillFailing}.`,
    "",
    "## Hard regressions (evidence rules; fail the check)",
    ...list(hardReg),
    ...(c.missingCases.length ? c.missingCases.map((id) => `- ${id}: case not run`) : []),
    "",
    "## Soft regressions (vary with live web results; look at them, do not fail)",
    ...list(softReg),
    "",
    "## Fixed (failed before, pass now)",
    ...list(c.fixed),
    "",
  ].join("\n");
}
