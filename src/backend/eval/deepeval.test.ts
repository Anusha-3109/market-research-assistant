import { describe, expect, it } from "vitest";
import type { AskAnswer } from "@/backend/agent/ask";
import { buildDeepEvalCases, deepEvalMarkdown, deepEvalRoundSchema, reportContext, summariseDeepEval, type DeepEvalItem, type DeepEvalRound } from "@/backend/eval/deepeval";
import type { Question } from "@/backend/eval/cases";
import { collectItems } from "@/backend/report/check";
import { sampleMarketReport } from "@/backend/report/fixtures";

const answer = (question: string, text: string, notInReport = false, cited = 1): AskAnswer => ({
  id: question,
  question,
  answer: text,
  citations: Array.from({ length: cited }, (_, n) => ({ n: n + 1, factId: `F${n + 1}`, claim: `claim ${n + 1}`, quote: `quote ${n + 1}`, url: "https://example.com", title: "t", official: false })),
  notInReport,
  createdAt: "2026-12-04T10:00:00Z",
});

const item = (over: Partial<DeepEvalItem>): DeepEvalItem => ({
  caseId: "c",
  question: "q",
  expect: "answered",
  notInReport: false,
  faithfulness: { score: 1, reason: "ok" },
  answerRelevancy: { score: 1, reason: "ok" },
  contextualRelevancy: { score: 1, reason: "ok" },
  ...over,
});

describe("reportContext", () => {
  it("gives one line for every fact, worked-out value and analysis Ask was given", () => {
    const report = sampleMarketReport();
    const lines = reportContext(report);
    expect(lines).toHaveLength(collectItems(report.body).length);
    expect(lines.some((l) => l.includes("(quote:"))).toBe(true);
  });
});

describe("buildDeepEvalCases", () => {
  const questions: Question[] = [
    { question: "What does it cost?", expect: "answered" } as Question,
    { question: "How many employees?", expect: "not_covered" } as Question,
    { question: "Never asked?", expect: "answered" } as Question,
  ];

  it("pairs each question with its saved answer, without source markers", () => {
    const cases = buildDeepEvalCases("c1", questions, sampleMarketReport(), [
      answer("What does it cost?", "It costs 18 EUR [1][2]. Sources: [1] [2]", false, 2),
      answer("How many employees?", "The report does not cover this.", true, 0),
    ]);
    expect(cases.map((c) => c.question)).toEqual(["What does it cost?", "How many employees?"]);
    expect(cases[0].answer).toBe("It costs 18 EUR.");
    expect(cases[0].cited).toEqual(['claim 1 (quote: "quote 1")', 'claim 2 (quote: "quote 2")']);
    expect(cases[1]).toMatchObject({ expect: "not_covered", notInReport: true, cited: [] });
  });

  it("gives the judge the report's analysis the answer drew on, after its facts", () => {
    const a = { ...answer("What does it cost?", "Small firms could compete [1].", false, 1), analysis: ["Small firms could compete on price."] };
    expect(buildDeepEvalCases("c1", questions, sampleMarketReport(), [a])[0].cited).toEqual(['claim 1 (quote: "quote 1")', "The report's analysis: Small firms could compete on price."]);
  });

  it("leaves out a question with no saved answer", () => {
    expect(buildDeepEvalCases("c1", questions, sampleMarketReport(), [])).toEqual([]);
  });
});

describe("summariseDeepEval", () => {
  it("averages each metric over the covered questions and counts passes", () => {
    const s = summariseDeepEval([
      item({ faithfulness: { score: 1, reason: null } }),
      item({ faithfulness: { score: 0.5, reason: null } }),
      item({ expect: "not_covered", notInReport: true, faithfulness: null, answerRelevancy: null, contextualRelevancy: null }),
      item({ expect: "not_covered", notInReport: false, faithfulness: null, answerRelevancy: null, contextualRelevancy: null }),
    ]);
    expect(s.covered).toBe(2);
    expect(s.metrics.faithfulness).toEqual({ average: 0.75, passed: 1, scored: 2 });
    expect(s.notCovered).toEqual({ asked: 2, saidSo: 1 });
  });

  it("does not count a metric that could not be scored", () => {
    const s = summariseDeepEval([item({ contextualRelevancy: null }), item({ contextualRelevancy: { score: null, reason: null, error: "timeout" } })]);
    expect(s.metrics.contextualRelevancy).toEqual({ average: null, passed: 0, scored: 0 });
  });
});

describe("deepEvalRoundSchema and deepEvalMarkdown", () => {
  const round: DeepEvalRound = {
    date: "2026-12-04",
    round: "final-2026-12-04",
    agentModel: "openai/gpt-4.1-mini",
    judge: "google/gemini-3.8-flash",
    deepevalVersion: "4.3.7",
    threshold: 0.7,
    costUsd: 0.05,
    items: [item({ question: "What | costs?", answerRelevancy: { score: 0.4, reason: "Off topic." } })],
  };

  it("refuses a results file with no scored questions", () => {
    expect(deepEvalRoundSchema.safeParse({ ...round, items: [] }).success).toBe(false);
    expect(deepEvalRoundSchema.safeParse(round).success).toBe(true);
  });

  it("writes the summary, every question and the reason for each score below the pass mark", () => {
    const md = deepEvalMarkdown(round, { c: "Case C" });
    expect(md).toContain("| Answer relevancy: it answers the question | 0.40 | 0 of 1 |");
    expect(md).toContain("| Case C | What / costs? |");
    expect(md).toContain("answerRelevancy 0.40: Off topic.");
    expect(md).toContain("$0.050");
  });
});
