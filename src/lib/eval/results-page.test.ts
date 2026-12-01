import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compareRounds, loadEvaluationPage, roundFiles } from "@/lib/eval/results-page";
import type { Totals } from "@/lib/eval/summary";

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
