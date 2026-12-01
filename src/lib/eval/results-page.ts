import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { CaseRun } from "@/lib/eval/run";
import { totals, type Totals } from "@/lib/eval/summary";

/**
 * What the Evaluation page shows, read from the saved files only: the latest
 * final round (or the latest round), the first round for "before and after",
 * the case titles and the person's ratings of market figures. It never runs
 * an evaluation and never calls a model. A missing or broken file gives
 * "no evaluation yet" instead of an error.
 */

export const EVAL_DIR = path.join(process.cwd(), "eval");

const roundSchema = z.object({
  // Rounds are saved with a stamp; a final round, put together from several, with a name.
  name: z.string().optional(),
  stamp: z.string().optional(),
  model: z.string(),
  runs: z.array(z.custom<CaseRun>((v) => typeof v === "object" && v !== null && "caseId" in v && "scores" in v)),
});

const ratingsSchema = z.object({
  round: z.string(),
  ratings: z.array(z.object({ case: z.string(), label: z.string(), rating: z.enum(["relevant", "partly", "not_relevant"]) })),
});

export interface Round {
  name: string;
  model: string;
  runs: CaseRun[];
  totals: Totals;
}

export interface RatingRow {
  caseId: string;
  label: string;
  person: string;
  panel: string | null;
  agree: boolean;
}

export interface EvaluationPage {
  final: Round;
  first: Round | null;
  titles: Record<string, string>;
  ratings: { round: string; rows: RatingRow[]; agree: number } | null;
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function readRound(file: string): Round | null {
  const parsed = roundSchema.safeParse(readJson(file));
  if (!parsed.success || !parsed.data.runs.length) return null;
  const name = parsed.data.name ?? parsed.data.stamp ?? path.basename(file, ".json");
  return { name, model: parsed.data.model, runs: parsed.data.runs, totals: totals(parsed.data.runs) };
}

/** The round files, oldest first: dated rounds sort by name, final rounds come last. */
export function roundFiles(dir: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const rank = (n: string) => (n.startsWith("final-") ? 1 : 0);
  return names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).map((n) => path.join(dir, n));
}

const key = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** The person's grade next to the panel's, figure by figure, from the round the person rated. */
export function compareRatings(ratings: z.infer<typeof ratingsSchema>, round: Round | null): EvaluationPage["ratings"] {
  if (!ratings.ratings.length) return null;
  const rows = ratings.ratings.map((r) => {
    const run = round?.runs.find((x) => x.caseId === r.case);
    const item = run?.scores.figures?.items.find((i) => key(i.label) === key(r.label));
    const panel = item?.relevance ?? null;
    return { caseId: r.case, label: r.label, person: r.rating, panel, agree: panel === r.rating };
  });
  return { round: ratings.round, rows, agree: rows.filter((r) => r.agree).length };
}

export function loadEvaluationPage(dir = EVAL_DIR): EvaluationPage | null {
  const files = roundFiles(path.join(dir, "results"));
  const rounds = files.map((f) => ({ file: f, round: readRound(f) })).filter((r): r is { file: string; round: Round } => r.round !== null);
  if (!rounds.length) return null;
  const final = rounds[rounds.length - 1].round;
  // Round 1: the earliest round that ran as many cases as the final one (single-case test rounds do not count).
  const first = rounds.slice(0, -1).find((r) => r.round.runs.length >= final.runs.length)?.round ?? null;

  const titles: Record<string, string> = {};
  try {
    for (const n of fs.readdirSync(path.join(dir, "cases")).filter((x) => x.endsWith(".json"))) {
      const c = readJson(path.join(dir, "cases", n)) as { id?: unknown; title?: unknown } | null;
      if (typeof c?.id === "string" && typeof c.title === "string") titles[c.id] = c.title;
    }
  } catch {
    // No case files: the page shows the case IDs.
  }

  const parsedRatings = ratingsSchema.safeParse(readJson(path.join(dir, "human-ratings.json")));
  const rated = parsedRatings.success ? rounds.find((r) => r.round.name === parsedRatings.data.round)?.round ?? null : null;
  const ratings = parsedRatings.success ? compareRatings(parsedRatings.data, rated) : null;

  return { final, first, titles, ratings };
}

export interface ChangeRow {
  label: string;
  first: string;
  final: string;
  change: string;
  direction: "better" | "worse" | "same" | "unknown";
  /** Set for measures in percent: drawn as a pair of bars. */
  bars?: { first: number; final: number };
}

const percent = (s: string): number | null => (/^\d+%$/.test(s) ? Number(s.slice(0, -1)) : null);

function changeRow(label: string, a: number | null, b: number | null, show: (n: number) => string, higherIsBetter: boolean, bars: boolean): ChangeRow {
  const first = a === null ? "–" : show(a);
  const final = b === null ? "–" : show(b);
  if (a === null || b === null) return { label, first, final, change: "–", direction: "unknown" };
  const diff = Math.round((b - a) * 1000) / 1000;
  const direction = diff === 0 ? "same" : diff > 0 === higherIsBetter ? "better" : "worse";
  const change = diff === 0 ? "same" : `${diff > 0 ? "+" : "−"}${show(Math.abs(diff)).replace("%", " pts")}`;
  return { label, first, final, change, direction, ...(bars ? { bars: { first: a, final: b } } : {}) };
}

/** Round 1 next to the final round: the percent measures (also drawn as bars), then counts, cost and time. */
export function compareRounds(first: Totals, final: Totals): ChangeRow[] {
  const pct = (n: number) => `${n}%`;
  const rec = (t: Totals) => (t.recall === null ? null : Math.round(t.recall * 100));
  return [
    changeRow("Companies found", rec(first), rec(final), pct, true, true),
    changeRow("Ask answered right", percent(first.ask), percent(final.ask), pct, true, true),
    changeRow("Quotes found again", percent(first.quotes), percent(final.quotes), pct, true, true),
    changeRow("Numbers in their quote", percent(first.numbers), percent(final.numbers), pct, true, true),
    changeRow("Revenue right", percent(first.revenue), percent(final.revenue), pct, true, true),
    changeRow("Relationship labels right", percent(first.labels), percent(final.labels), pct, true, true),
    changeRow("Prices right", percent(first.prices), percent(final.prices), pct, true, true),
    changeRow("Wrong companies included", first.wrongCompanies, final.wrongCompanies, String, false, false),
    changeRow("Customer names guessed", first.guessedNames, final.guessedNames, String, false, false),
    changeRow("Runs that failed", first.failedRuns, final.failedRuns, (n) => `${n} of ${final.runs}`, false, false),
    changeRow("Model cost per run", first.avgCostUsd, final.avgCostUsd, (n) => `$${n.toFixed(3)}`, false, false),
    changeRow("Time per run", first.avgSeconds, final.avgSeconds, (n) => `${n} s`, false, false),
  ];
}
