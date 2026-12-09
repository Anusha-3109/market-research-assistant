import { describe, expect, it } from "vitest";
import type { ModelCaller } from "@/backend/agent/model";
import { judgeFigures, majority, relevanceOf, type Judge } from "@/backend/eval/judge";
import { ScriptedModel } from "@/backend/agent/test-fakes";
import { sampleMarketReport } from "@/backend/report/fixtures";

type Answer = { product: "same" | "broader" | "much_broader" | "different"; place: "the_country" | "region_with_country" | "global" | "other_place" | "unclear"; year?: number | null };

/** A judge that answers every figure from a list (one answer per figure index). */
function judge(name: string, answers: Answer[]): Judge {
  return {
    name,
    model: new ScriptedModel({
      judge_market_figures: () => ({ verdicts: answers.map((a, index) => ({ index, year: null, reason: name, ...a })) }),
    }),
  };
}

const failing: Judge = { name: "broken", model: { structured: async () => Promise.reject(new Error("guardrail")) } as ModelCaller };

describe("the rule", () => {
  it("decides relevance from product, place and year", () => {
    expect(relevanceOf({ product: "same", place: "the_country", year: 2025 }, 2026)).toBe("relevant");
    expect(relevanceOf({ product: "same", place: "region_with_country", year: null }, 2026)).toBe("relevant");
    expect(relevanceOf({ product: "broader", place: "the_country", year: 2025 }, 2026)).toBe("partly");
    expect(relevanceOf({ product: "same", place: "global", year: 2026 }, 2026)).toBe("partly");
    expect(relevanceOf({ product: "different", place: "the_country", year: 2026 }, 2026)).toBe("not_relevant");
    expect(relevanceOf({ product: "much_broader", place: "the_country", year: 2026 }, 2026)).toBe("not_relevant");
    expect(relevanceOf({ product: "same", place: "other_place", year: 2026 }, 2026)).toBe("not_relevant");
    expect(relevanceOf({ product: "same", place: "the_country", year: 2021 }, 2026)).toBe("not_relevant"); // too old
  });

  it("takes the answer of more than half of the judges, never from one alone", () => {
    expect(majority(["same", "same", "broader"])).toBe("same");
    expect(majority(["same", "broader", "different"])).toBeNull();
    expect(majority(["same", "same"])).toBe("same");
    expect(majority(["same", "broader"])).toBeNull();
    expect(majority(["same"])).toBeNull();
  });
});

describe("the panel", () => {
  const twoFigures = () => {
    const report = sampleMarketReport();
    report.body.marketFigures.push({ ...report.body.marketFigures[0], label: "Second figure", year: null });
    return report;
  };
  const now = new Date("2026-12-01");

  it("uses the majority per question, and counts where all judges agree", async () => {
    const result = await judgeFigures(
      twoFigures(),
      [
        judge("a", [{ product: "same", place: "the_country" }, { product: "broader", place: "global" }]),
        judge("b", [{ product: "same", place: "the_country" }, { product: "broader", place: "global" }]),
        judge("c", [{ product: "broader", place: "the_country" }, { product: "broader", place: "global" }]),
      ],
      now,
    );
    expect(result.items.map((i) => i.relevance)).toEqual(["relevant", "partly"]);
    expect(result.items[0].answers.map((a) => a.relevance)).toEqual(["relevant", "relevant", "partly"]);
    expect(result).toMatchObject({ judges: ["a", "b", "c"], relevant: 1, partly: 1, allAgree: 1 });
  });

  it("marks a figure 'judges disagree' when no answer has a majority", async () => {
    const result = await judgeFigures(
      twoFigures(),
      [
        judge("a", [{ product: "same", place: "the_country" }, { product: "same", place: "the_country" }]),
        judge("b", [{ product: "broader", place: "the_country" }, { product: "same", place: "the_country" }]),
        judge("c", [{ product: "different", place: "the_country" }, { product: "same", place: "the_country" }]),
      ],
      now,
    );
    expect(result.items[0]).toMatchObject({ relevance: "judges_disagree", product: null });
    expect(result).toMatchObject({ disagree: 1, relevant: 1 });
  });

  it("keeps working when a judge fails, and needs two answers to decide", async () => {
    const report = sampleMarketReport();
    const two = await judgeFigures(report, [judge("a", [{ product: "same", place: "the_country" }]), judge("b", [{ product: "same", place: "the_country" }]), failing], now);
    expect(two.items[0]).toMatchObject({ relevance: "relevant", missing: ["broken"] });
    const one = await judgeFigures(report, [judge("a", [{ product: "same", place: "the_country" }]), failing], now);
    expect(one.items[0].relevance).toBe("judges_disagree");
  });

  it("uses the figure's own year over the judges'", async () => {
    const report = sampleMarketReport(); // the figure says 2025
    const result = await judgeFigures(report, [judge("a", [{ product: "same", place: "the_country", year: 2019 }]), judge("b", [{ product: "same", place: "the_country", year: 2019 }])], now);
    expect(result.items[0]).toMatchObject({ relevance: "relevant", year: 2025 });
  });
});
