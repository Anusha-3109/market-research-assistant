import { describe, expect, it } from "vitest";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";
import { compareReports, CompareModeError, latestRevenue, priceRanges, type DeepDiveComparison, type MarketComparison } from "@/backend/report/compare";

function france() {
  const r = sampleMarketReport();
  r.runId = "run-france";
  r.input = { product: "AI meeting assistant", country: "France" };
  r.body.competitors.push({ ...r.body.competitors[0], id: "C3", name: "Notiva" });
  r.body.prices.push(
    { ...r.body.prices[0], competitorId: "C3", plan: "Solo", amount: 19, fact: r.body.prices[0].fact },
    { ...r.body.prices[0], competitorId: "C3", plan: "Yearly", amount: 190, period: "per_year" },
  );
  return r;
}

describe("compareReports, market", () => {
  it("puts competitors in both reports, only in the first and only in the second", () => {
    const a = sampleMarketReport();
    a.body.competitors[0].name = "PROTOKOLLA"; // matched whatever its case
    a.body.competitors.push({ ...a.body.competitors[0], id: "C9", name: "Germanly" });
    const c = compareReports(a, france()) as MarketComparison;
    expect(c.competitors.shared.map((s) => [s.a.name, s.b.name])).toEqual([["PROTOKOLLA", "Protokolla"]]);
    expect(c.competitors.onlyA.map((x) => x.name)).toEqual(["Germanly"]);
    expect(c.competitors.onlyB.map((x) => x.name)).toEqual(["Notiva"]);
    expect(c.competitors.shared[0].b.fact?.id).toBe("F3");
  });

  it("leaves out competitors that were dropped", () => {
    const c = compareReports(sampleMarketReport(), sampleMarketReport()) as MarketComparison;
    expect([...c.competitors.onlyA, ...c.competitors.onlyB]).toEqual([]);
    expect(c.competitors.shared.map((s) => s.a.name)).toEqual(["Protokolla"]);
  });

  it("keeps the market figures of each report as they are", () => {
    const c = compareReports(sampleMarketReport(), france()) as MarketComparison;
    expect(c.figures.a[0].fact.id).toBe("F5");
    expect(c.figures.b).toHaveLength(1);
  });

  it("refuses a market report and a deep-dive", () => {
    expect(() => compareReports(sampleMarketReport(), cerenceDeepDive())).toThrow(CompareModeError);
  });
});

describe("priceRanges", () => {
  it("gives the lowest and highest price per currency and period, never mixing them", () => {
    const ranges = priceRanges(france());
    expect(ranges.map((r) => [r.currency, r.period, r.min.amount, r.max.amount, r.plans])).toEqual([
      ["EUR", "per_month", 19, 49.99, 2],
      ["EUR", "per_year", 190, 190, 1],
    ]);
    expect(ranges[0].min).toMatchObject({ competitor: "Notiva", plan: "Solo" });
  });

  it("skips plans whose price was not found", () => {
    const r = sampleMarketReport();
    r.body.prices.push({ competitorId: "C1", plan: "Enterprise", status: "not_found", amount: null, currency: null, period: null, fact: null });
    expect(priceRanges(r).map((x) => x.plans)).toEqual([1]);
  });
});

describe("compareReports, deep-dive", () => {
  it("shows the latest recurring revenue, skipping a one-off payment", () => {
    expect(latestRevenue(cerenceDeepDive())?.period).toBe("Q2 FY2026");
    const r = cerenceDeepDive();
    r.body.revenue = r.body.revenue.filter((x) => x.type === "one_off");
    expect(latestRevenue(r)).toBeNull();
  });

  it("lists companies both reports name, with each report's own type", () => {
    const b = cerenceDeepDive();
    b.runId = "run-soundhound";
    b.body.relationships = [{ ...b.body.relationships[1], company: "VOLKSWAGEN", type: "partner" }];
    const c = compareReports(cerenceDeepDive(), b) as DeepDiveComparison;
    expect(c.sharedRelationships.map((s) => [s.company, s.a.type, s.b.type])).toEqual([["Volkswagen", "customer", "partner"]]);
  });

  it("keeps only events from the 12 months before each report", () => {
    const b = cerenceDeepDive();
    b.body.events.push({ ...b.body.events[0], date: "2020-01-01" });
    const c = compareReports(cerenceDeepDive(), b) as DeepDiveComparison;
    expect(c.recentEvents.b.map((e) => e.date)).toEqual(["2026-04-08"]);
  });
});
