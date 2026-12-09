import { describe, expect, it } from "vitest";
import { checkReport, collectItems, formatIssues, type IssueCode } from "@/backend/report/check";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";

function codes(report: unknown): IssueCode[] {
  const result = checkReport(report);
  return result.ok ? [] : result.issues.map((i) => i.code);
}

describe("valid sample reports", () => {
  it("accepts the Cerence deep-dive", () => {
    const result = checkReport(cerenceDeepDive());
    expect(result.ok ? [] : formatIssues(result.issues)).toEqual([]);
  });

  it("accepts the market report", () => {
    const result = checkReport(sampleMarketReport());
    expect(result.ok ? [] : formatIssues(result.issues)).toEqual([]);
  });

  it("finds every fact, derived value and analysis item", () => {
    const kinds = collectItems(cerenceDeepDive().body).map((x) => x.item.kind);
    expect(kinds.filter((k) => k === "fact")).toHaveLength(8);
    expect(kinds.filter((k) => k === "derived")).toHaveLength(1);
    expect(kinds.filter((k) => k === "analysis")).toHaveLength(3);
  });
});

describe("rules for every report", () => {
  it("rejects a fact with no source", () => {
    const r = cerenceDeepDive();
    r.body.revenue[0].fact.sourceIds = [];
    expect(codes(r)).toEqual(["fact_no_source"]);
  });

  it("rejects a source ID that is not in the source list", () => {
    const r = cerenceDeepDive();
    r.body.revenue[0].fact.sourceIds = ["S99"];
    const result = checkReport(r);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues).toEqual([
        { code: "unknown_source", path: "body.revenue[0].fact", message: "Fact F1 cites S99, which is not in the source list." },
      ]);
    }
  });

  it("rejects an empty quote", () => {
    const r = cerenceDeepDive();
    r.body.events[0].fact.quote = "  ";
    expect(codes(r)).toEqual(["empty_quote"]);
  });

  it("rejects a derived value whose input is missing", () => {
    const r = cerenceDeepDive();
    r.body.derived[0].inputs = ["F1", "F42"];
    expect(codes(r)).toEqual(["derived_unknown_input"]);
  });

  it("rejects a derived value that rests on analysis", () => {
    const r = cerenceDeepDive();
    r.body.derived[0].inputs = ["A1"];
    expect(codes(r)).toEqual(["derived_unknown_input"]);
  });

  it("rejects analysis that rests on nothing", () => {
    const r = cerenceDeepDive();
    r.body.risks[0].basedOn = [];
    expect(codes(r)).toEqual(["analysis_no_basis"]);
  });

  it("rejects analysis that rests on an unknown item", () => {
    const r = cerenceDeepDive();
    r.body.openings.smallCompany[0].basedOn = ["F4", "F77"];
    expect(codes(r)).toEqual(["analysis_unknown_ref"]);
  });

  it("rejects an ID used twice", () => {
    const r = cerenceDeepDive();
    r.body.events[0].fact.id = "F1";
    expect(codes(r)).toContain("duplicate_id");
  });

  it("reports structural problems with their path", () => {
    const r = cerenceDeepDive() as unknown as { sources: { url: string }[] };
    r.sources[0].url = "not a url";
    const result = checkReport(r);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]).toMatchObject({ code: "schema", path: "sources.0.url" });
  });

  it("lists every problem, not only the first", () => {
    const r = cerenceDeepDive();
    r.body.revenue[0].fact.sourceIds = [];
    r.body.events[0].fact.quote = "";
    r.body.risks[0].basedOn = [];
    expect(codes(r).sort()).toEqual(["analysis_no_basis", "empty_quote", "fact_no_source"]);
  });
});

describe("deep-dive rules", () => {
  it("rejects a customer name that its quote does not contain", () => {
    const r = cerenceDeepDive();
    r.body.customerWins[1].customerName = "Toyota";
    expect(codes(r)).toEqual(["customer_name_not_in_quote"]);
  });

  it("accepts an unnamed customer described in words", () => {
    const r = cerenceDeepDive();
    expect(r.body.customerWins[1].customerName).toBeNull();
    expect(codes(r)).toEqual([]);
  });

  it("matches a customer name regardless of case and spacing", () => {
    const r = cerenceDeepDive();
    r.body.customerWins[0].fact.quote = "byd   will use Cerence xUI";
    expect(codes(r)).toEqual([]);
  });
});

describe("market rules", () => {
  it("rejects an included competitor without verification", () => {
    const r = sampleMarketReport();
    r.body.competitors[0].sellsInCountry = null;
    expect(codes(r)).toContain("competitor_unverified");
  });

  it("rejects a dropped competitor without a reason", () => {
    const r = sampleMarketReport();
    r.body.competitors[1].droppedReason = " ";
    expect(codes(r)).toEqual(["dropped_without_reason"]);
  });

  it("rejects a found price without a currency", () => {
    const r = sampleMarketReport();
    r.body.prices[0].currency = null;
    expect(codes(r)).toEqual(["price_incomplete"]);
  });

  it("rejects a not-found price that still has an amount", () => {
    const r = sampleMarketReport();
    Object.assign(r.body.prices[0], { status: "not_found", fact: null });
    // Removing the price's fact also leaves the two SWOT points that rested
    // on it pointing at nothing, which the checker reports as well.
    expect(codes(r).sort()).toEqual(["analysis_unknown_ref", "analysis_unknown_ref", "price_incomplete"]);
  });

  it("rejects a price read from a site other than the company's own", () => {
    const r = sampleMarketReport();
    r.body.prices[0].fact!.sourceIds = ["S2"];
    expect(codes(r)).toEqual(["price_not_official"]);
  });

  it("accepts a price on request from the company's own website", () => {
    const r = sampleMarketReport();
    Object.assign(r.body.prices[0], { status: "on_request", amount: null, currency: null, period: null });
    expect(codes(r)).toEqual([]);
  });

  it("rejects a price on request that has an amount or no source", () => {
    const withAmount = sampleMarketReport();
    Object.assign(withAmount.body.prices[0], { status: "on_request" });
    expect(codes(withAmount)).toEqual(["price_incomplete"]);
    const noSource = sampleMarketReport();
    Object.assign(noSource.body.prices[0], { status: "on_request", amount: null, fact: null });
    expect(codes(noSource)).toContain("price_incomplete");
  });

  it("rejects a price on request read from another site", () => {
    const r = sampleMarketReport();
    Object.assign(r.body.prices[0], { status: "on_request", amount: null, currency: null, period: null });
    r.body.prices[0].fact!.sourceIds = ["S2"];
    expect(codes(r)).toEqual(["price_not_official"]);
  });

  it("rejects a price for a company that is not a competitor", () => {
    const r = sampleMarketReport();
    r.body.prices[0].competitorId = "C9";
    expect(codes(r)).toEqual(["price_unknown_competitor"]);
  });

  it("requires market figures to be marked as estimates", () => {
    const r = sampleMarketReport() as unknown as { body: { marketFigures: { estimate: boolean }[] } };
    r.body.marketFigures[0].estimate = false;
    expect(codes(r)).toEqual(["schema"]);
  });
});
