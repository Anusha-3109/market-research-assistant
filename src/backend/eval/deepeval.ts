import { z } from "zod";
import type { AskAnswer } from "@/backend/agent/ask";
import type { Question } from "@/backend/eval/cases";
import { collectItems } from "@/backend/report/check";
import type { Report } from "@/backend/report/schema";

/**
 * DeepEval on Ask: the answers an evaluation round saved, scored by DeepEval
 * (an open-source evaluation library, run in Python from eval/deepeval/) with
 * a judge from another model family than the agent's.
 *
 * - Faithfulness: the answer says only what the report's facts say. Its context
 *   is everything Ask was given (the report's facts, worked-out values and analysis).
 * - Answer relevancy: the answer answers the question.
 * - Contextual relevancy: what the answer cites fits the question: its facts, and
 *   the report's analysis it drew on (answers saved before Ask kept that: facts only).
 *
 * Only questions the report covers are scored this way. For a question it does
 * not cover, the right answer is "the report does not cover this", which
 * relevancy metrics would mark down; those are counted as said so or not.
 */

export const DEEPEVAL_JUDGE = "google/gemini-3.8-flash";
/** DeepEval's pass mark for each metric, 0 to 1. */
export const DEEPEVAL_PASS = 0.7;

export const METRICS = ["faithfulness", "answerRelevancy", "contextualRelevancy"] as const;
export type Metric = (typeof METRICS)[number];

/** One question as sent to the Python scorer. */
export interface DeepEvalCase {
  caseId: string;
  question: string;
  expect: Question["expect"];
  /** The answer without its [1] source markers. */
  answer: string;
  notInReport: boolean;
  /** Everything Ask was given: one line per fact, worked-out value or analysis. */
  context: string[];
  /** The facts the answer cites, claim and quote, and the report's analysis it drew on. */
  cited: string[];
}

/** What Ask was given about the report, line by line, as askReport builds it. */
export function reportContext(report: Report): string[] {
  return collectItems(report.body).map(({ item }) => {
    if (item.kind === "fact") return `${item.claim} (quote: "${item.quote}")`;
    if (item.kind === "derived") return `${item.claim}: ${item.amount} ${item.unit} (worked out as ${item.formula})`;
    return `The report's analysis: ${item.text}`;
  });
}

const stripMarkers = (s: string) =>
  s
    .replace(/\s*Sources:(\s*\[\d+\])+\s*$/, "")
    .replace(/\s*\[\d+\]/g, "")
    .trim();

/**
 * The test cases of one evaluation run: each of the case's questions with the
 * answer the run saved for it. A question without a saved answer is left out.
 */
export function buildDeepEvalCases(caseId: string, questions: readonly Question[], report: Report, answers: readonly AskAnswer[]): DeepEvalCase[] {
  const context = reportContext(report);
  const out: DeepEvalCase[] = [];
  for (const q of questions) {
    const a = answers.find((x) => x.question.trim() === q.question.trim());
    if (!a) continue;
    out.push({
      caseId,
      question: q.question,
      expect: q.expect,
      answer: stripMarkers(a.answer),
      notInReport: a.notInReport,
      context,
      cited: [...a.citations.map((c) => `${c.claim} (quote: "${c.quote}")`), ...(a.analysis ?? []).map((t) => `The report's analysis: ${t}`)],
    });
  }
  return out;
}

const metricResult = z.object({ score: z.number().min(0).max(1).nullable(), reason: z.string().nullable(), error: z.string().nullable().optional() });

export const deepEvalItemSchema = z.object({
  caseId: z.string(),
  question: z.string(),
  expect: z.enum(["answered", "not_covered"]),
  notInReport: z.boolean(),
  faithfulness: metricResult.nullable(),
  answerRelevancy: metricResult.nullable(),
  contextualRelevancy: metricResult.nullable(),
});
export type DeepEvalItem = z.infer<typeof deepEvalItemSchema>;

/** What the Python scorer writes. */
export const scorerOutputSchema = z.object({ items: z.array(deepEvalItemSchema), costUsd: z.number().nullable(), deepevalVersion: z.string() });

export interface MetricSummary {
  /** Average over the questions scored, 0 to 1; null when none was. */
  average: number | null;
  passed: number;
  scored: number;
}

export interface DeepEvalSummary {
  /** Questions the report covers. */
  covered: number;
  metrics: Record<Metric, MetricSummary>;
  /** Questions it does not cover, and how many answers said so. */
  notCovered: { asked: number; saidSo: number };
}

export function summariseDeepEval(items: readonly DeepEvalItem[], pass = DEEPEVAL_PASS): DeepEvalSummary {
  const covered = items.filter((i) => i.expect === "answered");
  const notCovered = items.filter((i) => i.expect === "not_covered");
  const metric = (m: Metric): MetricSummary => {
    const scores = covered.map((i) => i[m]?.score).filter((s): s is number => typeof s === "number");
    return {
      average: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : null,
      passed: scores.filter((s) => s >= pass).length,
      scored: scores.length,
    };
  };
  return {
    covered: covered.length,
    metrics: { faithfulness: metric("faithfulness"), answerRelevancy: metric("answerRelevancy"), contextualRelevancy: metric("contextualRelevancy") },
    notCovered: { asked: notCovered.length, saidSo: notCovered.filter((i) => i.notInReport).length },
  };
}

export const deepEvalRoundSchema = z.object({
  /** When DeepEval ran, YYYY-MM-DD. */
  date: z.string(),
  /** The evaluation round whose answers were scored, e.g. final-2026-12-04. */
  round: z.string(),
  /** True when the questions were asked again on the round's reports, instead of using its saved answers. */
  reask: z.boolean().optional(),
  agentModel: z.string(),
  judge: z.string(),
  deepevalVersion: z.string(),
  threshold: z.number(),
  costUsd: z.number().nullable(),
  items: z.array(deepEvalItemSchema).min(1),
});
export type DeepEvalRound = z.infer<typeof deepEvalRoundSchema>;

const fmt = (s: number | null | undefined) => (typeof s === "number" ? s.toFixed(2) : "–");
const LABELS: Record<Metric, string> = {
  faithfulness: "Faithfulness: the answer stays within the report",
  answerRelevancy: "Answer relevancy: it answers the question",
  contextualRelevancy: "Contextual relevancy: the facts it cites fit the question",
};

export function deepEvalMarkdown(r: DeepEvalRound, titles: Record<string, string> = {}): string {
  const s = summariseDeepEval(r.items, r.threshold);
  const lines = [
    `# DeepEval on Ask, ${r.date}`,
    "",
    `${r.reask ? `The case questions asked again on the reports of round \`${r.round}\`` : `The Ask answers saved by round \`${r.round}\``} (agent ${r.agentModel}), scored by DeepEval ${r.deepevalVersion} with ${r.judge} as the judge. Pass mark ${r.threshold}. Judge cost ${r.costUsd === null ? "unknown" : `$${r.costUsd.toFixed(3)}`}.`,
    "",
    `## Questions the report covers (${s.covered})`,
    "",
    "| Metric | Average | Passed |",
    "|---|---|---|",
    ...METRICS.map((m) => `| ${LABELS[m]} | ${fmt(s.metrics[m].average)} | ${s.metrics[m].passed} of ${s.metrics[m].scored} |`),
    "",
    `## Questions the report does not cover (${s.notCovered.asked})`,
    "",
    `Said the report does not cover it: ${s.notCovered.saidSo} of ${s.notCovered.asked}. Relevancy is not scored here: an honest "not covered" is the right answer.`,
    "",
    "## Per question",
    "",
    "| Case | Question | Expected | Faithfulness | Answer relevancy | Contextual relevancy |",
    "|---|---|---|---|---|---|",
    ...r.items.map(
      (i) =>
        `| ${titles[i.caseId] ?? i.caseId} | ${i.question.replace(/\|/g, "/")} | ${i.expect === "answered" ? "answered" : `not covered (${i.notInReport ? "said so" : "answered anyway"})`} | ${fmt(i.faithfulness?.score)} | ${fmt(i.answerRelevancy?.score)} | ${fmt(i.contextualRelevancy?.score)} |`,
    ),
  ];
  const low = r.items.flatMap((i) =>
    METRICS.flatMap((m) => {
      const x = i[m];
      if (!x) return [];
      if (x.error) return [`- ${i.question} · ${m}: not scored (${x.error})`];
      if (typeof x.score === "number" && x.score < r.threshold) return [`- ${i.question} · ${m} ${x.score.toFixed(2)}: ${x.reason ?? "no reason given"}`];
      return [];
    }),
  );
  if (low.length) lines.push("", "## Below the pass mark, with the judge's reason", "", ...low);
  return `${lines.join("\n")}\n`;
}
