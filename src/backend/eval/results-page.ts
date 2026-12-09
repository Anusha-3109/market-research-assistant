import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { isAgentModel } from "@/backend/agent/models";
import { deepEvalRoundSchema, summariseDeepEval, type DeepEvalRound, type DeepEvalSummary } from "@/backend/eval/deepeval";
import type { CaseRun } from "@/backend/eval/run";
import { totals, type Totals } from "@/backend/eval/summary";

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

export interface JudgeStat {
  judge: string;
  /** Figures this judge answered on. */
  figures: number;
  /** Same relevance as the panel's majority. */
  agreesPanel: number;
  /** Read the product, the place and the year the same way as the panel's majority. */
  sameProduct: number;
  samePlace: number;
  sameYear: number;
  relevant: number;
  partly: number;
  notRelevant: number;
  /** Against the person's ratings, in the rated round; null when there are none. */
  person: { agree: number; rated: number } | null;
}

export interface EvaluationPage {
  final: Round;
  first: Round | null;
  /** The latest full round of each agent model, the final round's model first. */
  models: Round[];
  /** Each judge, over every figure in every saved round. */
  judges: JudgeStat[];
  titles: Record<string, string>;
  ratings: { round: string; rows: RatingRow[]; agree: number } | null;
  /** The newest DeepEval scoring of Ask (eval/results/deepeval/), or null when there is none. */
  /** file: its name without .json, e.g. 2026-12-04b. */
  deepEval: { round: DeepEvalRound; summary: DeepEvalSummary; file: string } | null;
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

/** Each judge's answers next to the panel's majority, over all rounds; and next to the person's ratings in the rated round. */
export function judgeStats(rounds: Round[], ratings: z.infer<typeof ratingsSchema> | null): JudgeStat[] {
  const stats = new Map<string, JudgeStat>();
  const stat = (judge: string) => {
    let s = stats.get(judge);
    if (!s) {
      s = { judge, figures: 0, agreesPanel: 0, sameProduct: 0, samePlace: 0, sameYear: 0, relevant: 0, partly: 0, notRelevant: 0, person: null };
      stats.set(judge, s);
    }
    return s;
  };
  for (const round of rounds)
    for (const run of round.runs)
      for (const item of run.scores.figures?.items ?? [])
        for (const a of item.answers ?? []) {
          const s = stat(a.judge);
          s.figures++;
          if (a.relevance === item.relevance) s.agreesPanel++;
          if (a.product === item.product) s.sameProduct++;
          if (a.place === item.place) s.samePlace++;
          if (a.year === item.year) s.sameYear++;
          if (a.relevance === "relevant") s.relevant++;
          else if (a.relevance === "partly") s.partly++;
          else s.notRelevant++;
        }
  const rated = ratings ? rounds.find((r) => r.name === ratings.round) : undefined;
  if (ratings && rated)
    for (const r of ratings.ratings) {
      const item = rated.runs.find((x) => x.caseId === r.case)?.scores.figures?.items.find((i) => key(i.label) === key(r.label));
      for (const a of item?.answers ?? []) {
        const s = stat(a.judge);
        s.person ??= { agree: 0, rated: 0 };
        s.person.rated++;
        if (a.relevance === r.rating) s.person.agree++;
      }
    }
  return [...stats.values()];
}

/** The newest DeepEval results file (named by date); a broken or missing one gives null. */
export function loadDeepEval(dir: string): { round: DeepEvalRound; summary: DeepEvalSummary; file: string } | null {
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return null;
  }
  for (const n of names.reverse()) {
    const parsed = deepEvalRoundSchema.safeParse(readJson(path.join(dir, n)));
    if (parsed.success) return { round: parsed.data, summary: summariseDeepEval(parsed.data.items, parsed.data.threshold), file: n.replace(/\.json$/, "") };
  }
  return null;
}

export function loadEvaluationPage(dir = EVAL_DIR): EvaluationPage | null {
  const files = roundFiles(path.join(dir, "results"));
  const rounds = files.map((f) => ({ file: f, round: readRound(f) })).filter((r): r is { file: string; round: Round } => r.round !== null);
  if (!rounds.length) return null;
  const final = rounds[rounds.length - 1].round;
  const full = (r: Round) => r.runs.length >= final.runs.length;
  // Round 1: the earliest full round of the same model (single-case test rounds and other models do not count).
  const first = rounds.slice(0, -1).find((r) => full(r.round) && r.round.model === final.model)?.round ?? null;
  // Other models: the latest full round of each model the app offers. Models evaluated and
  // left out (their rounds stay in eval/results) are not shown, so they are not read as a choice.
  const latest = new Map<string, Round>();
  for (const { round } of rounds.slice(0, -1)) {
    if (full(round) && round.model !== final.model && isAgentModel(round.model)) latest.set(round.model, round);
  }
  const models = [final, ...latest.values()];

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
  const judges = judgeStats(
    rounds.map((r) => r.round),
    parsedRatings.success ? parsedRatings.data : null,
  );

  return { final, first, models, judges, titles, ratings, deepEval: loadDeepEval(path.join(dir, "results", "deepeval")) };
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

/** The cheapest and the dearest model per run, from the models compared; null with fewer than two. */
export function costRange(models: Round[]): { low: { model: string; cost: number }; high: { model: string; cost: number } } | null {
  if (models.length < 2) return null;
  const by = [...models].sort((a, b) => a.totals.avgCostUsd - b.totals.avgCostUsd);
  const pick = (r: Round) => ({ model: r.model, cost: r.totals.avgCostUsd });
  return { low: pick(by[0]), high: pick(by[by.length - 1]) };
}

/** What the start screen shows next to a model: its latest full round's results, in percent and dollars. */
export interface ModelStat {
  companies: number | null;
  ask: number | null;
  costUsd: number;
}

/** Each evaluated model's latest full round, by model ID; models without a round are missing. */
export function modelStats(page: EvaluationPage | null): Record<string, ModelStat> {
  const out: Record<string, ModelStat> = {};
  for (const m of page?.models ?? []) {
    const t = m.totals;
    out[m.model] = { companies: t.recall === null ? null : Math.round(t.recall * 100), ask: percent(t.ask), costUsd: t.avgCostUsd };
  }
  return out;
}

export interface ModelRow {
  label: string;
  /** One value per model, in the order of the models; null when the round has no value. */
  values: (number | null)[];
  /** The values as text, for the table. */
  shown: string[];
  /** Set for measures in percent: drawn as bars. */
  bars: boolean;
}

/** The agent models side by side: the percent measures (drawn as bars), then counts, cost and time. */
export function compareModels(models: Totals[]): ModelRow[] {
  const row = (label: string, get: (t: Totals) => number | null, show: (n: number, t: Totals) => string, bars: boolean): ModelRow => {
    const values = models.map(get);
    return { label, values, shown: values.map((v, i) => (v === null ? "–" : show(v, models[i]))), bars };
  };
  const pct = (n: number) => `${n}%`;
  return [
    row("Companies found", (t) => (t.recall === null ? null : Math.round(t.recall * 100)), pct, true),
    row("Ask answered right", (t) => percent(t.ask), pct, true),
    row("Quotes found again", (t) => percent(t.quotes), pct, true),
    row("Numbers in their quote", (t) => percent(t.numbers), pct, true),
    row("Revenue right", (t) => percent(t.revenue), pct, true),
    row("Relationship labels right", (t) => percent(t.labels), pct, true),
    row("Prices right", (t) => percent(t.prices), pct, true),
    row("Wrong companies included", (t) => t.wrongCompanies, String, false),
    row("Customer names guessed", (t) => t.guessedNames, String, false),
    row("Runs that failed", (t) => t.failedRuns, (n, t) => `${n} of ${t.runs}`, false),
    row("Model cost per run", (t) => t.avgCostUsd, (n) => `$${n.toFixed(3)}`, false),
    row("Time per run", (t) => t.avgSeconds, (n) => `${n} s`, false),
  ];
}
