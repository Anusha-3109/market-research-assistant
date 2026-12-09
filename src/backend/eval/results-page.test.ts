import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compareModels, compareRounds, costRange, judgeStats, loadEvaluationPage, modelStats, roundFiles, type EvaluationPage } from "@/backend/eval/results-page";
import type { Totals } from "@/backend/eval/summary";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function evalDir(files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "markavi-eval-"));
  dirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
  }
  return dir;
}

const run = (caseId: string, figures?: { label: string; relevance: string }[]) => ({
  caseId,
  keyStatus: "checked",
  runId: "r",
  startedAt: "",
  status: "done",
  error: null,
  limitHit: null,
  seconds: 10,
  usage: { costUsd: 0.01, searches: 1, pages: 1, credits: 0 },
  scores: {
    integrity: null,
    deepDive: null,
    ask: null,
    market: { found: ["A"], missed: [], wrong: [], notInKey: [], recall: 1, prices: { expected: 0, correct: 0, wrong: [], companyMissing: 0 } },
    figures: figures ? { figures: figures.length, relevant: 0, partly: 0, notRelevant: 0, disagree: 0, allAgree: 0, items: figures } : undefined,
  },
});

describe("Evaluation page data", () => {
  it("shows the final round, the first round and the person's ratings next to the panel's", () => {
    const dir = evalDir({
      "results/2026-11-30T10-00-00.json": { stamp: "2026-11-30T10-00-00", model: "m", runs: [run("x", [{ label: "Germany X market (2025)", relevance: "partly" }, { label: "AI market", relevance: "partly" }]), run("y")] },
      "results/2026-12-01T10-00-00.json": { name: "2026-12-01T10-00-00", model: "m", runs: [run("x")] },
      "results/final-2026-12-01.json": { name: "final-2026-12-01", model: "m", runs: [run("x"), run("y")] },
      "cases/1-x.json": { id: "x", title: "Product X, Germany" },
      "human-ratings.json": {
        round: "2026-11-30T10-00-00",
        ratings: [
          { case: "x", label: "Germany X market", rating: "partly" },
          { case: "x", label: "AI market", rating: "not_relevant" },
        ],
      },
    });
    const page = loadEvaluationPage(dir)!;
    expect(page.final.name).toBe("final-2026-12-01");
    expect(page.final.totals.runs).toBe(2);
    expect(page.first?.name).toBe("2026-11-30T10-00-00");
    expect(page.titles).toEqual({ x: "Product X, Germany" });
    expect(page.ratings?.agree).toBe(1);
    expect(page.ratings?.rows[1]).toMatchObject({ person: "not_relevant", panel: "partly", agree: false });
  });

  it("says there is no evaluation when the results are missing or broken", () => {
    expect(loadEvaluationPage(evalDir({}))).toBeNull();
    expect(loadEvaluationPage(evalDir({ "results/a.json": "{ not json", "results/b.json": { name: "b", model: "m", runs: [] } }))).toBeNull();
  });

  it("keeps working without case titles or ratings, and with one round has no before and after", () => {
    const dir = evalDir({ "results/final-x.json": { name: "final-x", model: "m", runs: [run("x")] }, "human-ratings.json": "broken" });
    const page = loadEvaluationPage(dir)!;
    expect(page.first).toBeNull();
    expect(page.titles).toEqual({});
    expect(page.ratings).toBeNull();
  });

  it("orders rounds by date and puts final rounds last", () => {
    const dir = evalDir({ "results/final-a.json": {}, "results/2026-12-01.json": {}, "results/2026-11-30.json": {}, "results/notes.md": "" });
    expect(roundFiles(path.join(dir, "results")).map((f) => path.basename(f))).toEqual(["2026-11-30.json", "2026-12-01.json", "final-a.json"]);
  });

  it("takes as round 1 the earliest round with all the cases, not a one-case test round", () => {
    const dir = evalDir({
      "results/2026-11-29.json": { stamp: "one-case", model: "m", runs: [run("x")] },
      "results/2026-11-30.json": { stamp: "full", model: "m", runs: [run("x"), run("y")] },
      "results/final-a.json": { name: "final-a", model: "m", runs: [run("x"), run("y")] },
    });
    expect(loadEvaluationPage(dir)?.first?.name).toBe("full");
  });

  const deepEvalFile = (date: string, faithfulness: number) => ({
    date,
    round: "final-a",
    agentModel: "m",
    judge: "j",
    deepevalVersion: "4.3.7",
    threshold: 0.7,
    costUsd: 0.05,
    items: [{ caseId: "x", question: "q", expect: "answered", notInReport: false, faithfulness: { score: faithfulness, reason: null }, answerRelevancy: null, contextualRelevancy: null }],
  });

  it("shows the newest DeepEval results, and none while there is no valid file", () => {
    const base = { "results/final-a.json": { name: "final-a", model: "m", runs: [run("x")] } };
    expect(loadEvaluationPage(evalDir(base))?.deepEval).toBeNull();
    const page = loadEvaluationPage(
      evalDir({
        ...base,
        "results/deepeval/2026-12-03.json": deepEvalFile("2026-12-03", 0.5),
        "results/deepeval/2026-12-04.json": deepEvalFile("2026-12-04", 0.9),
        "results/deepeval/2026-12-05.json": "{ broken",
      }),
    )!;
    expect(page.deepEval?.round.date).toBe("2026-12-04");
    expect(page.deepEval?.file).toBe("2026-12-04");
    expect(page.deepEval?.summary.metrics.faithfulness).toEqual({ average: 0.9, passed: 1, scored: 1 });
    // The DeepEval folder is not read as an evaluation round.
    expect(page.final.name).toBe("final-a");
  });
});

describe("models and judges", () => {
  const answer = (judge: string, relevance: string, product = "broader") => ({ judge, relevance, product, place: "the_country", year: 2025, reason: "" });
  const figure = (label: string, relevance: string, answers: unknown[]) => ({ label, relevance, product: "broader", place: "the_country", year: 2025, answers });

  it("compares the latest full round of each model, the final round's model first, and keeps round 1 to the same model", () => {
    const a = "openai/gpt-4.1-mini";
    const b = "openai/gpt-4o-mini";
    const dir = evalDir({
      "results/2026-11-27.json": { stamp: "left-out", model: "mistralai/mistral-large-4", runs: [run("x"), run("y")] },
      "results/2026-11-28.json": { stamp: "other-old", model: b, runs: [run("x"), run("y")] },
      "results/2026-11-29.json": { stamp: "other-new", model: b, runs: [run("x"), run("y")] },
      "results/2026-11-30.json": { stamp: "c-one-case", model: "google/gemini-3.8-flash", runs: [run("x")] },
      "results/2026-12-01.json": { stamp: "a-first", model: a, runs: [run("x"), run("y")] },
      "results/final-a.json": { name: "final-a", model: a, runs: [run("x"), run("y")] },
    });
    const page = loadEvaluationPage(dir)!;
    // A model evaluated but not offered in the app (Mistral here) is not shown.
    expect(page.models.map((m) => m.name)).toEqual(["final-a", "other-new"]);
    expect(page.first?.name).toBe("a-first");
  });

  it("counts each judge's answers against the panel and against the person", () => {
    const items = [
      figure("X market", "partly", [answer("j1", "partly"), answer("j2", "not_relevant", "other")]),
      figure("Y market", "partly", [answer("j1", "partly"), answer("j2", "partly")]),
    ];
    const stats = judgeStats(
      [{ name: "r1", model: "m", runs: [run("x", items)] as never, totals: {} as Totals }],
      { round: "r1", ratings: [{ case: "x", label: "X market", rating: "not_relevant" }] },
    );
    const j2 = stats.find((s) => s.judge === "j2")!;
    expect(j2).toMatchObject({ figures: 2, agreesPanel: 1, sameProduct: 1, partly: 1, notRelevant: 1, person: { agree: 1, rated: 1 } });
    expect(stats.find((s) => s.judge === "j1")).toMatchObject({ agreesPanel: 2, person: { agree: 0, rated: 1 } });
    expect(judgeStats([], null)).toEqual([]);
  });
});

describe("models side by side", () => {
  it("gives one value per model, as bars for percents and as text with a dash when missing", () => {
    const base: Totals = { figures: "–", runs: 5, checkedRuns: 5, failedRuns: 1, recall: 0.4, wrongCompanies: 0, prices: "0%", revenue: "100%", labels: "88%", guessedNames: 0, quotes: "100%", numbers: "99%", ask: "83%", avgCostUsd: 0.053, avgSeconds: 99 };
    const rows = compareModels([base, { ...base, recall: null, ask: "–", failedRuns: 0, avgCostUsd: 0.1 }]);
    const by = (l: string) => rows.find((r) => r.label === l)!;
    expect(by("Companies found")).toMatchObject({ values: [40, null], shown: ["40%", "–"], bars: true });
    expect(by("Ask answered right").values).toEqual([83, null]);
    expect(by("Runs that failed")).toMatchObject({ shown: ["1 of 5", "0 of 5"], bars: false });
    expect(by("Model cost per run").shown).toEqual(["$0.053", "$0.100"]);
  });

  it("gives each evaluated model's numbers for the start screen, and nothing without an evaluation", () => {
    const totals = (recall: number | null, ask: string, avgCostUsd: number) => ({ recall, ask, avgCostUsd }) as Totals;
    const page = { models: [{ name: "a", model: "openai/gpt-4.1-mini", runs: [], totals: totals(0.4, "83%", 0.0533) }, { name: "b", model: "openai/gpt-4o-mini", runs: [], totals: totals(null, "–", 0.014) }] } as unknown as EvaluationPage;
    expect(modelStats(page)).toEqual({
      "openai/gpt-4.1-mini": { companies: 40, ask: 83, costUsd: 0.0533 },
      "openai/gpt-4o-mini": { companies: null, ask: null, costUsd: 0.014 },
    });
    expect(modelStats(null)).toEqual({});
  });

  it("gives the cheapest and the dearest model per run, and nothing with one model", () => {
    const round = (model: string, avgCostUsd: number) => ({ name: model, model, runs: [], totals: { avgCostUsd } as Totals });
    expect(costRange([round("a", 0.053), round("b", 0.089), round("c", 0.014)])).toEqual({ low: { model: "c", cost: 0.014 }, high: { model: "b", cost: 0.089 } });
    expect(costRange([round("a", 0.053)])).toBeNull();
  });
});

describe("before and after", () => {
  it("draws percent measures as bars, says what got better or worse, and shows a missing value as –", () => {
    const base: Totals = { figures: "–", runs: 5, checkedRuns: 5, failedRuns: 1, recall: 0.27, wrongCompanies: 0, prices: "0%", revenue: "100%", labels: "100%", guessedNames: 0, quotes: "98%", numbers: "98%", ask: "75%", avgCostUsd: 0.036, avgSeconds: 99 };
    const rows = compareRounds(base, { ...base, failedRuns: 0, recall: 0.4, labels: "88%", ask: "–", avgCostUsd: 0.053 });
    const by = (l: string) => rows.find((r) => r.label === l)!;
    expect(by("Companies found")).toMatchObject({ first: "27%", final: "40%", change: "+13 pts", direction: "better", bars: { first: 27, final: 40 } });
    expect(by("Relationship labels right")).toMatchObject({ change: "−12 pts", direction: "worse" });
    expect(by("Ask answered right")).toMatchObject({ final: "–", direction: "unknown" });
    expect(by("Ask answered right").bars).toBeUndefined();
    expect(by("Runs that failed")).toMatchObject({ first: "1 of 5", final: "0 of 5", direction: "better" });
    expect(by("Model cost per run")).toMatchObject({ change: "+$0.017", direction: "worse" });
    expect(by("Prices right").direction).toBe("same");
  });
});
