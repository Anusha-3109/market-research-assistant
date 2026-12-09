import { describe, expect, it } from "vitest";
import { ageSummary, cutoff, factAges } from "@/backend/report/age";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";

const NOW = new Date("2026-12-07T12:00:00Z");

describe("cutoff", () => {
  it("is the same day two years earlier", () => {
    expect(cutoff(NOW)).toBe("2024-12-07");
  });
});

describe("factAges", () => {
  it("uses the source's publish date first", () => {
    const r = sampleMarketReport();
    r.sources[1].publishedAt = "2021-03-01"; // S2, cited by F1 and F6
    const ages = factAges(r, NOW);
    expect(ages.get("F1")).toEqual({ date: "2021-03-01", old: true });
  });

  it("takes the newest of a fact's sources, so a recent page keeps it current", () => {
    const r = sampleMarketReport();
    r.sources[0].publishedAt = "2020-01-01";
    r.sources[1].publishedAt = "2026-06-01";
    r.body.overview[0] = { ...r.body.overview[0], sourceIds: ["S1", "S2"] } as (typeof r.body.overview)[number];
    expect(factAges(r, NOW).get("F1")?.old).toBe(false);
  });

  it("falls back to the date the fact is as of", () => {
    const ages = factAges(cerenceDeepDive(), NOW);
    expect(ages.get("F1")).toEqual({ date: "2025-12-31", old: false });
  });

  it("falls back to a market figure's past year, counted as its last day", () => {
    const r = sampleMarketReport();
    r.body.marketFigures[0].year = 2023;
    expect(factAges(r, NOW).get("F5")).toEqual({ date: "2023-12-31", old: true });
    r.body.marketFigures[0].year = 2024; // ends after the cutoff: not old yet
    expect(factAges(r, NOW).get("F5")?.old).toBe(false);
  });

  it("does not date a market figure by a future year (a projection)", () => {
    const r = sampleMarketReport();
    r.body.marketFigures[0].year = 2030;
    expect(factAges(r, NOW).get("F5")).toEqual({ date: null, old: false });
  });

  it("leaves out facts resting only on EU project records", () => {
    const r = sampleMarketReport();
    r.sources[2] = { ...r.sources[2], type: "eu_project", publishedAt: "2019-01-01" }; // S3, cited by F5
    expect(factAges(r, NOW).has("F5")).toBe(false);
  });
});

describe("ageSummary", () => {
  it("counts old and undated facts", () => {
    const r = sampleMarketReport();
    r.sources[1].publishedAt = "2021-03-01"; // F1 and F6 old
    expect(ageSummary(r, NOW)).toEqual({ total: 6, old: 2, undated: 3 });
  });

  it("counts nothing old in a report whose pages have no dates", () => {
    const s = ageSummary(sampleMarketReport(), NOW);
    expect(s.old).toBe(0);
    expect(s.undated).toBeGreaterThan(0);
  });
});
