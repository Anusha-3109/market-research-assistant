import { describe, expect, it } from "vitest";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";
import { nameKey, reportChanges, sameResearch } from "@/backend/report/changes";

describe("nameKey", () => {
  it("ignores case, accents, spaces and punctuation", () => {
    expect(nameKey("tl;dv")).toBe(nameKey("TLDV"));
    expect(nameKey("Café  Pro")).toBe("cafepro");
  });
});

describe("reportChanges, market", () => {
  it("finds nothing when the reports have the same competitors, prices and figures", () => {
    expect(reportChanges(sampleMarketReport(), sampleMarketReport())).toEqual([]);
  });

  it("lists a new competitor with the fact that cites it", () => {
    const before = sampleMarketReport();
    const after = sampleMarketReport();
    after.body.competitors.push({ ...after.body.competitors[0], id: "C3", name: "Notiva" });
    const changes = reportChanges(before, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ area: "competitors", type: "added", label: "Notiva" });
    expect(changes[0].fact?.id).toBe("F3");
  });

  it("calls a competitor missing now 'not found', and does not list its prices again", () => {
    const before = sampleMarketReport();
    const after = sampleMarketReport();
    after.body.competitors = after.body.competitors.filter((c) => c.id !== "C1");
    after.body.prices = [];
    const changes = reportChanges(before, after);
    expect(changes).toEqual([{ area: "competitors", type: "not_found", label: "Protokolla", before: null, after: null, fact: null }]);
  });

  it("shows a price that moved, with before and after", () => {
    const before = sampleMarketReport();
    const after = sampleMarketReport();
    after.body.prices[0] = { ...after.body.prices[0], amount: 59.99 };
    const [change] = reportChanges(before, after);
    expect(change).toMatchObject({ area: "prices", type: "changed", label: "Protokolla · Team plan", before: "49.99 EUR per month", after: "59.99 EUR per month" });
    expect(change.fact?.id).toBe("F4");
  });

  it("matches a competitor and plan whatever their case or spacing", () => {
    const before = sampleMarketReport();
    const after = sampleMarketReport();
    after.body.competitors[0].name = "PROTOKOLLA";
    after.body.prices[0].plan = "team  plan";
    expect(reportChanges(before, after)).toEqual([]);
  });

  it("lists a figure for a newer year as added, and the older one as not found this time", () => {
    const before = sampleMarketReport();
    const after = sampleMarketReport();
    after.body.marketFigures[0] = { ...after.body.marketFigures[0], year: 2026, amount: 1.5 };
    const changes = reportChanges(before, after);
    expect(changes.map((c) => [c.type, c.label, c.after ?? c.before])).toEqual([
      ["added", "German AI meeting assistant market size (2026)", "1.5 EUR billion"],
      ["not_found", "German AI meeting assistant market size (2025)", "1.2 EUR billion"],
    ]);
  });

  it("ignores competitors that were left out and prices that were not found", () => {
    const before = sampleMarketReport();
    const after = sampleMarketReport();
    after.body.competitors = after.body.competitors.filter((c) => c.included);
    after.body.prices.push({ competitorId: "C1", plan: "Enterprise", status: "not_found", amount: null, currency: null, period: null, fact: null });
    expect(reportChanges(before, after)).toEqual([]);
  });
});

describe("reportChanges, deep-dive", () => {
  it("lists a new revenue period, but not an older period that dropped out", () => {
    const before = cerenceDeepDive();
    const after = cerenceDeepDive();
    after.body.revenue = after.body.revenue.filter((r) => r.period !== "Q1 FY2026");
    after.body.revenue.push({ ...after.body.revenue[0], period: "Q3 FY2026", amount: 70 });
    const changes = reportChanges(before, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ area: "revenue", type: "added", label: "Q3 FY2026 · Total revenue", after: "70 USD million" });
  });

  it("shows a relationship not found this time and a new customer win", () => {
    const before = cerenceDeepDive();
    const after = cerenceDeepDive();
    after.body.relationships = after.body.relationships.filter((r) => r.company !== "SoundHound");
    after.body.customerWins.push({ ...after.body.customerWins[0], customerName: "Kia", customerDescription: "Kia" });
    const changes = reportChanges(before, after);
    expect(changes.map((c) => [c.area, c.type, c.label])).toEqual([
      ["relationships", "not_found", "SoundHound"],
      ["customerWins", "added", "Kia · Cerence xUI (cars sold outside China)"],
    ]);
  });

  it("compares nothing between a market report and a deep-dive", () => {
    expect(reportChanges(sampleMarketReport(), cerenceDeepDive())).toEqual([]);
  });
});

describe("sameResearch", () => {
  it("matches the same inputs whatever their case and spacing", () => {
    expect(sameResearch({ mode: "market", input: { product: "AI meeting assistant", country: "Germany" } }, { mode: "market", input: { product: " ai  meeting assistant", country: "germany" } })).toBe(true);
  });

  it("does not match another country or mode", () => {
    const a = { mode: "market", input: { product: "AI meeting assistant", country: "Germany" } };
    expect(sameResearch(a, { mode: "market", input: { product: "AI meeting assistant", country: "France" } })).toBe(false);
    expect(sameResearch(a, { mode: "deep_dive", input: { product: "AI meeting assistant", country: "Germany" } })).toBe(false);
  });
});
