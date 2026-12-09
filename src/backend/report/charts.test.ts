import { describe, expect, it } from "vitest";
import { MAP_SIDE_LIMIT, marketTrend, moneyOf, niceScale, priceLadder, priceLadders, relationshipSides, revenueBars, seriesKey, trendCharts } from "@/backend/report/charts";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";
import type { DeepDiveReport } from "@/backend/report/schema";

function market() {
  const r = sampleMarketReport();
  const base = r.body.prices[0];
  r.body.competitors.push({ ...r.body.competitors[0], id: "C3", name: "Notiva" }, { ...r.body.competitors[0], id: "C4", name: "Quietly" });
  r.body.prices.push(
    { ...base, plan: "Team", amount: 99 },
    { ...base, plan: "Team again", amount: 99 },
    { ...base, plan: "Yearly", amount: 499, period: "per_year" },
    { ...base, competitorId: "C3", plan: "Solo", amount: 9, currency: "EUR" },
    { ...base, competitorId: "C3", plan: "Solo US", amount: 12, currency: "USD" },
    { ...base, competitorId: "C4", plan: "Any", status: "not_found", amount: null, currency: null, fact: null },
  );
  return r;
}

describe("priceLadder", () => {
  it("draws distinct monthly amounts per competitor, lowest first, with their facts", () => {
    const l = priceLadder(market())!;
    const protokolla = l.rows.find((r) => r.name === "Protokolla")!;
    expect(protokolla.amounts).toEqual([49.99, 99]);
    expect(protokolla.facts.length).toBeGreaterThan(0);
    expect(l.max).toBe(100);
    expect(l.ticks).toEqual([0, 20, 40, 60, 80, 100]);
  });

  it("gives a competitor one row per currency and never converts", () => {
    const rows = priceLadder(market())!.rows.filter((r) => r.name === "Notiva");
    expect(rows.map((r) => [r.currency, r.amounts])).toEqual([
      ["EUR", [9]],
      ["USD", [12]],
    ]);
  });

  it("lists competitors whose prices are not published, and leaves out dropped ones", () => {
    const l = priceLadder(market())!;
    expect(l.notPublished).toEqual(["Quietly"]);
    expect(l.rows.some((r) => r.name === "ChatHelper")).toBe(false);
  });

  it("is null when no monthly price was found", () => {
    const r = sampleMarketReport();
    r.body.prices = r.body.prices.map((p) => ({ ...p, period: "per_year" as const }));
    expect(priceLadder(r)).toBeNull();
  });

  it("draws one ladder per period, each on its own scale, so yearly or one-time prices still get a chart", () => {
    const r = market();
    r.body.prices = r.body.prices.map((p) => ({ ...p, period: "one_time" as const }));
    const ladders = priceLadders(r);
    expect(ladders.map((l) => l.period)).toEqual(["one_time"]);
    expect(ladders[0].rows.find((x) => x.name === "Protokolla")!.amounts).toEqual([49.99, 99, 499]); // every price was made one-time above
    const mixed = market();
    expect(priceLadders(mixed).map((l) => l.period)).toEqual(["per_month", "per_year"]);
    expect(priceLadders(mixed)[1].max).toBe(500); // the yearly scale, not the monthly one
  });

  it("lists a competitor as not published only when no price was found in any period", () => {
    const r = market();
    expect(priceLadders(r)[0].notPublished).toEqual(["Quietly"]);
    expect(priceLadders(r)[1].notPublished).toEqual(["Quietly"]);
  });
});

function deepDive(revenue: DeepDiveReport["body"]["revenue"]) {
  const r = cerenceDeepDive();
  r.body.revenue = revenue;
  return r;
}
const row = (period: string, type: "recurring" | "one_off" | "unknown", amount: number, unit = "USD million") => ({
  period,
  label: "Revenue",
  type,
  amount,
  unit,
  fact: cerenceDeepDive().body.revenue[0].fact,
});

describe("niceScale", () => {
  it("ends on a round number at or above the highest value, in at most 5 steps", () => {
    expect(niceScale(27)).toEqual({ max: 30, ticks: [0, 10, 20, 30] });
    expect(niceScale(18)).toEqual({ max: 20, ticks: [0, 5, 10, 15, 20] });
    expect(niceScale(499)).toEqual({ max: 500, ticks: [0, 100, 200, 300, 400, 500] });
    expect(niceScale(0.8)).toEqual({ max: 0.8, ticks: [0, 0.2, 0.4, 0.6, 0.8] });
    expect(niceScale(0.9)).toEqual({ max: 1, ticks: [0, 0.2, 0.4, 0.6, 0.8, 1] });
  });

  it("still gives a scale for nothing to draw", () => {
    expect(niceScale(0)).toEqual({ max: 1, ticks: [0, 1] });
  });
});

describe("revenueBars", () => {
  it("takes a reported total as the height, with its one-off part apart", () => {
    const c = revenueBars(deepDive([row("Q1 (ended 2025-12-31)", "unknown", 115.1), row("Q1 (ended 2025-12-31)", "one_off", 49.5)]))!;
    expect(c.bars[0]).toMatchObject({ total: 115.1, oneOff: 49.5, rest: 65.6, date: "2025-12-31" });
    expect(c.bars[0].facts).toHaveLength(2);
  });

  it("stacks a one-off on top when only recurring revenue is given", () => {
    const c = revenueBars(deepDive([row("P", "recurring", 60), row("P", "one_off", 20)]))!;
    expect(c.bars[0]).toMatchObject({ total: 80, oneOff: 20, rest: 60 });
  });

  it("draws a period with only a one-off amount", () => {
    expect(revenueBars(deepDive([row("P", "one_off", 12)]))!.bars[0]).toMatchObject({ total: 12, oneOff: 12, rest: 0 });
  });

  it("sorts periods by their date and uses the unit most rows use, counting the rest as left out", () => {
    const c = revenueBars(deepDive([row("Q3 (ended 2026-06-30)", "unknown", 69.6), row("Q1 (ended 2025-12-31)", "unknown", 60), row("FY (ended 2025-09-30)", "unknown", 250000, "USD thousand")]))!;
    expect(c.unit).toBe("USD million");
    expect(c.bars.map((b) => b.total)).toEqual([60, 69.6]);
    expect(c.leftOut).toBe(1);
  });

  it("is null without revenue", () => {
    expect(revenueBars(deepDive([]))).toBeNull();
  });
});

describe("relationshipSides", () => {
  it("puts competitors left and the others right, keeping each one's place in the list", () => {
    const r = cerenceDeepDive();
    const s = relationshipSides(r)!;
    expect(s.left.every((n) => n.relationship.type === "competitor")).toBe(true);
    expect(s.right.every((n) => n.relationship.type !== "competitor")).toBe(true);
    for (const n of [...s.left, ...s.right]) expect(r.body.relationships[n.index]).toBe(n.relationship);
  });

  it("shows at most 6 a side and counts the rest", () => {
    const r = cerenceDeepDive();
    const one = r.body.relationships.find((x) => x.type === "competitor")!;
    r.body.relationships = Array.from({ length: 9 }, (_, i) => ({ ...one, company: `Rival ${i}` }));
    const s = relationshipSides(r)!;
    expect(s.left).toHaveLength(MAP_SIDE_LIMIT);
    expect(s.right).toHaveLength(0);
    expect(s.more).toBe(3);
  });

  it("is null without relationships", () => {
    const r = cerenceDeepDive();
    r.body.relationships = [];
    expect(relationshipSides(r)).toBeNull();
  });
});

describe("moneyOf", () => {
  it("reads the currency and turns the amount into millions", () => {
    expect(moneyOf(1.2, "EUR billion")).toEqual({ currency: "EUR", millions: 1200 });
    expect(moneyOf(82.2, "million USD")).toEqual({ currency: "USD", millions: 82.2 });
    expect(moneyOf(11.35, "Billion USD")).toEqual({ currency: "USD", millions: 11350 });
    expect(moneyOf(500, "USD thousand")).toEqual({ currency: "USD", millions: 0.5 });
  });

  it("is null for a share, a growth rate or a unit without a currency", () => {
    expect(moneyOf(42.3, "percent")).toBeNull();
    expect(moneyOf(18.7, "%")).toBeNull();
    expect(moneyOf(12, "units sold")).toBeNull();
    expect(moneyOf(12, "net sales million")).toBeNull();
    expect(moneyOf(3, "€ billion")).toEqual({ currency: "EUR", millions: 3000 });
  });
});

describe("seriesKey", () => {
  it("is the same for a market's size now and its projection", () => {
    expect(seriesKey("Netherlands dental 3D printing market size in 2025")).toBe(seriesKey("Netherlands dental 3D printing market size projection for 2030"));
    expect(seriesKey("Germany meal kit delivery market revenue")).toBe(seriesKey("Germany meal kit delivery market revenue forecast"));
    expect(seriesKey("Global Real Estate CRM System Market size 2025 (global)")).toBe(seriesKey("Projected Global Real Estate CRM System Market size 2033"));
  });

  it("keeps different segments apart", () => {
    expect(seriesKey("Netherlands desktop 3D printing market size projection")).not.toBe(seriesKey("Netherlands dental 3D printing market size projection for 2030"));
    expect(seriesKey("Germany meal kit delivery market value")).not.toBe(seriesKey("Germany meal kit delivery market revenue"));
  });
});

describe("marketTrend", () => {
  const NOW = new Date("2026-07-02T00:00:00Z");
  function withFigures(list: [string, number | null, string, number | null][]) {
    const r = sampleMarketReport();
    const fact = r.body.marketFigures[0].fact;
    r.body.marketFigures = list.map(([label, amount, unit, year]) => ({ label, amount, unit, year, estimate: true as const, fact }));
    return r;
  }

  it("joins a market's figures into one line, oldest first, and marks later years as projections", () => {
    const t = marketTrend(
      withFigures([
        ["Netherlands dental 3D printing market size projection for 2030", 108.3, "million USD", 2030],
        ["Netherlands dental 3D printing market size in 2025", 43.1, "million USD", 2025],
        ["Netherlands desktop 3D printing market size projection", 82.2, "million USD", 2030],
      ]),
      NOW,
    )!;
    expect(t.currency).toBe("USD");
    expect(t.scale).toBe("million");
    expect(t.series[0].points.map((p) => [p.year, p.value, p.projected])).toEqual([
      [2025, 43.1, false],
      [2030, 108.3, true],
    ]);
    expect(t.series[1].points).toHaveLength(1);
    expect(t.today).toBeCloseTo(2026.5, 1);
  });

  it("puts million and billion on one scale, in billions when the largest is 1000 million or more", () => {
    const t = marketTrend(
      withFigures([
        ["Global CRM market size", 11.35, "Billion USD", 2025],
        ["Global CRM market size projection", 22950, "million USD", 2033],
      ]),
      NOW,
    )!;
    expect(t.scale).toBe("billion");
    expect(t.series[0].points.map((p) => p.value)).toEqual([11.35, 22.95]);
  });

  it("never converts currencies: keeps the most used one and counts the rest", () => {
    const t = marketTrend(
      withFigures([
        ["A market size", 10, "million USD", 2024],
        ["A market size projection", 20, "million USD", 2030],
        ["German market size", 1.2, "EUR billion", 2025],
      ]),
      NOW,
    )!;
    expect(t.currency).toBe("USD");
    expect(t.otherCurrency).toBe(1);
  });

  it("lists shares, growth rates and figures without a year under the chart instead of drawing them", () => {
    const t = marketTrend(
      withFigures([
        ["A market size", 10, "million USD", 2024],
        ["A market size projection", 20, "million USD", 2030],
        ["Germany market share", 42.3, "percent", 2025],
        ["Germany CAGR", 18.7, "%", null],
      ]),
      NOW,
    )!;
    expect(t.notDrawn.map((f) => f.label)).toEqual(["Germany market share", "Germany CAGR"]);
  });

  it("never joins two figures of the same year", () => {
    const t = marketTrend(
      withFigures([
        ["Meal kit market", 1909, "million USD", 2025],
        ["Meal kit market (value)", 2.1, "billion USD", 2025],
      ]),
      NOW,
    )!;
    expect(t.series.map((s) => s.points.length)).toEqual([1, 1]);
  });

  it("is null with fewer than two money figures in one currency", () => {
    expect(marketTrend(withFigures([["German meal kit market size", 1.2, "EUR billion", 2025]]), NOW)).toBeNull();
    expect(marketTrend(withFigures([["A", 1, "million USD", 2025], ["B", 1, "EUR billion", 2025]]), NOW)).toBeNull();
    expect(marketTrend(withFigures([]), NOW)).toBeNull();
  });
});

describe("trend charts", () => {
  function withTrends() {
    const r = sampleMarketReport();
    const base = r.body.trends[0];
    r.body.trends = [
      { ...base, id: "F90", claim: "The US holds 22.3% of the market", quote: "a 22.3% share", figure: { label: "United States share", value: 22.3, unit: "%", year: null } },
      { ...base, id: "F91", claim: "North America grew 38.5%", quote: "38.5% share in 2025", figure: { label: "North America share", value: 38.5, unit: "%", year: 2025 } },
      { ...base, id: "F92", claim: "Firms invest in AI CRM", quote: "investing in AI", figure: undefined },
    ];
    return r;
  }

  it("draws the trends that state a percentage, largest first, and keeps the others as text", () => {
    const chart = trendCharts(withTrends())!;
    expect(chart.lines).toEqual([]);
    expect(chart.bars.map((b) => [b.label, b.value, b.year])).toEqual([
      ["North America share", 38.5, 2025],
      ["United States share", 22.3, null],
    ]);
    expect(chart.barMax).toBe(40);
    expect(chart.withoutFigure.map((t) => t.id)).toEqual(["F92"]);
  });

  it("ignores a saved figure whose percentage is not in its quote, and needs two bars", () => {
    const r = withTrends();
    r.body.trends[1].figure = { label: "North America share", value: 41, unit: "%", year: null };
    expect(trendCharts(r)).toBeNull();
    expect(trendCharts(sampleMarketReport())).toBeNull(); // older reports: no figures
  });

  it("never scales past 100%", () => {
    const r = withTrends();
    r.body.trends[0] = { ...r.body.trends[0], quote: "a 96% share", figure: { label: "Top share", value: 96, unit: "%", year: null } };
    expect(trendCharts(r)!.barMax).toBe(100);
  });

  it("draws a line for a trend whose quote states two or more years, and leaves a single bar as text", () => {
    const r = withTrends();
    r.body.trends[1] = {
      ...r.body.trends[1],
      quote: "share rose from 31% in 2023 to 38.5% in 2025",
      figure: { label: "North America share", value: 38.5, unit: "%", year: 2025, otherYears: [{ year: 2023, value: 31 }] },
    };
    const chart = trendCharts(r)!;
    expect(chart.lines.map((l) => [l.label, l.points])).toEqual([
      ["North America share", [{ year: 2023, value: 31 }, { year: 2025, value: 38.5 }]],
    ]);
    expect(chart.years).toEqual([2023, 2025]);
    expect(chart.lineMax).toBe(40);
    // One bar left says nothing a sentence does not: it stays text.
    expect(chart.bars).toEqual([]);
    expect(chart.withoutFigure.map((t) => t.id).sort()).toEqual(["F90", "F92"]);
  });

  it("draws a bar instead of a line when a saved other year is not in the quote", () => {
    const r = withTrends();
    r.body.trends[1].figure = { label: "North America share", value: 38.5, unit: "%", year: 2025, otherYears: [{ year: 2021, value: 12 }] };
    const chart = trendCharts(r)!;
    expect(chart.lines).toEqual([]);
    expect(chart.bars.map((b) => b.label)).toEqual(["North America share", "United States share"]);
  });
});
