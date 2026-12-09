import { describe, expect, it } from "vitest";
import type { AskAnswer } from "@/backend/agent/ask";
import { evalCaseSchema, type DeepDiveKey, type MarketKey } from "@/backend/eval/cases";
import { claimNumbersBacked, normaliseName, sameCompany, samePeriod, scoreAnswers, scoreDeepDive, scoreIntegrity, scoreMarket } from "@/backend/eval/score";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";

const SRC = "https://example.test/source";

const marketKey = (over: Partial<MarketKey> = {}): MarketKey => ({
  mustFind: [{ name: "Protokolla", aliases: [], site: "protokolla.test", source: SRC }],
  mustNotInclude: [],
  prices: [{ company: "Protokolla", plan: "Team", amount: 49.99, alsoAccept: [], currency: "EUR", period: "per_month", source: SRC }],
  ...over,
});

const deepKey = (over: Partial<DeepDiveKey> = {}): DeepDiveKey => ({
  revenue: [
    { period: "Q1 FY2026", label: "Total revenue", type: "unknown", amount: 115.1, tolerance: 0.15, source: SRC },
    { period: "Q1 FY2026", label: "Patent license payment", type: "one_off", amount: 49.5, tolerance: 0.15, source: SRC },
  ],
  relationships: [
    { company: "SoundHound AI", aliases: ["SoundHound"], type: "competitor", source: SRC },
    { company: "Volkswagen", aliases: [], type: "customer", source: SRC },
  ],
  mayName: ["BYD"],
  mustNotName: [],
  ...over,
});

describe("company names", () => {
  it("match across legal forms, punctuation, an 'AI' ending and the website", () => {
    expect(normaliseName("Sally AI GmbH")).toBe("sallyai");
    expect(normaliseName("tl;dv")).toBe("tldv");
    expect(sameCompany({ name: "Sally" }, { name: "Sally AI" })).toBe(true);
    expect(sameCompany({ name: "tldv" }, { name: "tl;dv" })).toBe(true);
    expect(sameCompany({ name: "Meeting Helper", website: "https://www.tldv.io/de/" }, { name: "tl;dv", site: "tldv.io" })).toBe(true);
    expect(sameCompany({ name: "Otter.ai" }, { name: "Fireflies.ai" })).toBe(false);
  });
});

describe("market score", () => {
  it("counts found companies and correct prices", () => {
    const score = scoreMarket(sampleMarketReport(), marketKey());
    expect(score).toMatchObject({ found: ["Protokolla"], missed: [], wrong: [], recall: 1, prices: { expected: 1, correct: 1, wrong: [] } });
  });

  it("names a missed company, a wrong one and one the key does not know", () => {
    const report = sampleMarketReport();
    report.body.competitors[1].included = true; // ChatHelper, a general chatbot
    const score = scoreMarket(report, marketKey({
      mustFind: [...marketKey().mustFind, { name: "Tucan.ai", aliases: [], site: "tucan.ai", source: SRC }],
      mustNotInclude: [{ name: "ChatHelper", aliases: [], site: null, source: SRC, reason: "a general chatbot" }],
    }));
    expect(score.missed).toEqual(["Tucan.ai"]);
    expect(score.recall).toBe(0.5);
    expect(score.wrong).toEqual([{ name: "ChatHelper", reason: "a general chatbot" }]);

    const unknown = scoreMarket(report, marketKey());
    expect(unknown.notInKey).toEqual(["ChatHelper"]);
  });

  it("finds a wrong price, and does not count a price whose company was not found", () => {
    const report = sampleMarketReport();
    report.body.prices[0].amount = 59.99;
    expect(scoreMarket(report, marketKey()).prices).toMatchObject({ expected: 1, correct: 0 });
    expect(scoreMarket(report, marketKey()).prices.wrong[0]).toMatch(/key 49.99 EUR per_month; report 59.99 EUR per_month/);
    const monthly = marketKey({ prices: [{ ...marketKey().prices[0], amount: 44.99, alsoAccept: [59.99] }] });
    expect(scoreMarket(report, monthly).prices.correct).toBe(1); // the monthly-billing price is also right
    report.body.competitors[0].included = false;
    expect(scoreMarket(report, marketKey()).prices).toMatchObject({ expected: 0, companyMissing: 1 });
  });
});

describe("deep-dive score", () => {
  it("checks revenue against the filing, the one-off apart, and relationship labels", () => {
    const score = scoreDeepDive(cerenceDeepDive(), deepKey());
    expect(score.revenue).toMatchObject({ expected: 2, correct: 2 });
    expect(score.oneOffSeparated).toBe(true);
    expect(score.relationships).toMatchObject({ expected: 2, found: 2, labelCorrect: 2 });
    expect(score.guessedNames).toEqual([]);
  });

  it("finds a wrong figure, a one-off counted as recurring, and a wrong label", () => {
    const report = cerenceDeepDive();
    report.body.revenue[0].amount = 116;
    report.body.revenue[1].type = "recurring";
    report.body.relationships[0].type = "partner";
    const score = scoreDeepDive(report, deepKey());
    expect(score.revenue.correct).toBe(0);
    expect(score.oneOffSeparated).toBe(false);
    expect(score.relationships.wrongLabel).toEqual(["SoundHound AI: key competitor, report partner"]);
  });

  it("scores only the periods the report gives, and lists periods the key does not know", () => {
    const key = deepKey({
      revenue: [...deepKey().revenue, { period: "Q3 FY2026", label: "Total revenue", type: "unknown", amount: 69.6, tolerance: 0.15, source: SRC }],
    });
    const score = scoreDeepDive(cerenceDeepDive(), key);
    expect(score.revenue.expected).toBe(2); // Q3 is not in this report, so it is not counted
    expect(score.revenue.periodsNotInKey).toEqual(["Q2 FY2026"]);
  });

  it("flags a customer name the source does not give", () => {
    const report = cerenceDeepDive();
    const unnamed = report.body.customerWins.find((w) => w.customerName === null)!;
    unnamed.customerName = "Toyota"; // the quote says only "a major Japanese automaker"
    expect(scoreDeepDive(report, deepKey()).guessedNames).toEqual(["Toyota"]);
    expect(scoreDeepDive(cerenceDeepDive(), deepKey({ mustNotName: ["BYD"] })).guessedNames).toEqual(["BYD"]);
  });
});

describe("numbers in a claim", () => {
  it("are backed by the quote, also in another unit or as a period's end date", () => {
    const xbrl = "RevenueFromContractWithCustomerExcludingAssessedTax: 69587000 USD for 2026-04-01 to 2026-06-30";
    expect(claimNumbersBacked("Revenue for the quarter ending 2026-06-30 was $69.6M", xbrl)).toBe(true);
    expect(claimNumbersBacked("Revenue for the quarter ending 2026-06-30 was $72.0M", xbrl)).toBe(false);
    expect(claimNumbersBacked("Patent license payment: $49.5M in the quarter ending 2025-12-31", "Q1FY26 revenue included $49.5 million")).toBe(false);
  });
});

describe("periods", () => {
  it("match by name, or by last day and kind", () => {
    expect(samePeriod("Q3 FY2026", { period: "Q3  FY2026" })).toBe(true);
    expect(samePeriod("quarter ending 2026-06-30", { period: "Q3 FY2026", endsOn: "2026-06-30" })).toBe(true);
    expect(samePeriod("quarter ending 2025-09-30", { period: "FY2025", endsOn: "2025-09-30" })).toBe(false); // Q4, not the year
    expect(samePeriod("fiscal year ending 2025-09-30", { period: "FY2025", endsOn: "2025-09-30" })).toBe(true);
  });
});

describe("evidence checks", () => {
  it("re-finds quotes in the recorded page text, and reports one that is not there", () => {
    const report = sampleMarketReport();
    const texts = new Map([["https://protokolla.test/de/preise", "KI-Meeting-Assistent für Ihre Besprechungen. Für Teams in ganz Deutschland. Team-Tarif: 49,99 € pro Monat"]]);
    const ok = scoreIntegrity(report, texts);
    expect(ok.checkerOk).toBe(true);
    expect(ok.quotes).toMatchObject({ checked: 3, found: 3 });
    expect(ok.amounts).toEqual({ checked: 2, backed: 2 });

    report.body.prices[0].fact!.quote = "Team-Tarif: 39,99 € pro Monat";
    const bad = scoreIntegrity(report, texts);
    expect(bad.quotes.found).toBe(2);
    expect(bad.amounts.backed).toBe(1);
  });
});

describe("Ask score", () => {
  const answer = (over: Partial<AskAnswer>): AskAnswer => ({ id: "q", question: "", answer: "", citations: [], notInReport: false, createdAt: "", ...over });
  it("wants sources for covered questions and 'not covered' for the rest", () => {
    const questions = [
      { question: "Cheapest plan?", expect: "answered" as const, mustMention: ["49.99"], needs: [] },
      { question: "Reviews?", expect: "not_covered" as const, mustMention: [], needs: [] },
      { question: "Price in Germany?", expect: "answered" as const, mustMention: [], needs: [] },
    ];
    const citation = { n: 1, sourceId: "S1", url: "https://protokolla.test/", title: "x", site: "protokolla.test", official: true, quote: "x" };
    const score = scoreAnswers(questions, [
      answer({ answer: "€49.99 a month [1]", citations: [citation as never] }),
      answer({ notInReport: false, answer: "Reviews are great." }),
      answer({ answer: "€49.99", citations: [] }),
    ]);
    expect(score.right).toBe(1);
    expect(score.problems).toEqual([expect.stringMatching(/should say the report does not cover it/), expect.stringMatching(/answered without a source/)]);
  });
});

describe("Ask score and report gaps", () => {
  it("counts 'not covered' as right when the report lacks what the question needs", () => {
    const report = sampleMarketReport(); // has Protokolla and its price, nothing about tl;dv
    const q = (question: string, needs: string[]) => ({ question, expect: "answered" as const, mustMention: [], needs });
    const notCovered = { id: "q", question: "", answer: "Not covered.", citations: [], notInReport: true, createdAt: "" };
    const score = scoreAnswers([q("tl;dv price?", ["tl;dv"]), q("Protokolla price?", ["protokolla", "49.99"])], [notCovered, notCovered], report);
    expect(score.gaps).toEqual(["tl;dv price?"]);
    expect(score).toMatchObject({ asked: 1, right: 0 });
    expect(score.problems[0]).toMatch(/Protokolla price\?.*said not covered/);
  });
});

describe("case files", () => {
  it("refuse a key item without its source", () => {
    const parsed = evalCaseSchema.safeParse({
      id: "x", title: "x", tests: "x", keyStatus: "draft", mode: "market", input: { product: "x", country: "Germany" },
      key: { mustFind: [{ name: "A" }], mustNotInclude: [], prices: [] },
    });
    expect(parsed.success).toBe(false);
  });
});

describe("Ask score: what a question needs must be in one fact", () => {
  it("counts a company's cost as a gap when only other companies have prices", () => {
    const report = sampleMarketReport(); // Protokolla has a price; the words "protokolla" and "costs" are in one fact
    const q = (question: string, needs: string[]) => ({ question, expect: "answered" as const, mustMention: [], needs });
    const notCovered = { id: "q", question: "", answer: "Not covered.", citations: [], notInReport: true, createdAt: "" };
    // "interest" is in the trend fact, "49.99" only in Protokolla's price: not one fact.
    const score = scoreAnswers([q("Price of interest?", ["interest", "49.99"])], [notCovered], report);
    expect(score.gaps).toEqual(["Price of interest?"]);
    expect(score).toMatchObject({ asked: 0, right: 0, problems: [] });
  });
});

describe("a price with the right amount in another currency", () => {
  it("is listed apart: not counted right, not counted wrong", () => {
    const report = sampleMarketReport();
    report.body.prices[0].currency = "USD"; // a site that shows dollars to the visitor's location
    const { prices } = scoreMarket(report, marketKey());
    expect(prices).toMatchObject({ expected: 1, correct: 0, wrong: [] });
    expect(prices.otherCurrency).toEqual([expect.stringMatching(/key 49.99 EUR; report 49.99 USD/)]);
  });
});

describe("EU funding score", () => {
  const fact = { kind: "fact" as const, id: "F90", claim: "x", sourceIds: ["S1"], quote: "x", asOf: null };
  const entry = (company: string, organisation: string, project: string, euContribution: number | null) => ({
    company, organisation, country: "DE", role: "participant" as const, euContribution, partners: [], fact,
    project: { acronym: project, title: "", startDate: null, endDate: null, status: null, euContribution: null },
  });
  const key = {
    mustFind: [
      { company: "Cerence", organisation: "CERENCE GMBH", project: "SOUNDS", euContribution: 252788, source: SRC },
      { company: "Tucan.ai", organisation: "TUCAN AI GMBH", project: "X", euContribution: null, source: SRC },
    ],
    mustNotMatch: [{ company: "Nuance", organisation: "NUANCE COMMUNICATIONS UK LIMITED", reason: "another legal company", source: SRC }],
  };

  it("counts only companies the run looked up, and checks the amount", async () => {
    const { scoreEuFunding } = await import("@/backend/eval/score");
    const report = sampleMarketReport();
    report.body.euFunding = { entries: [entry("Cerence Inc.", "CERENCE GMBH", "SOUNDS", 252788.4)], searched: ["Cerence Inc."] };
    expect(scoreEuFunding(report, key)).toMatchObject({ expected: 1, found: 1, missed: [], wrongMatch: [], notInKey: [] });
    report.body.euFunding.entries[0].euContribution = 99;
    expect(scoreEuFunding(report, key)!.wrongAmount).toEqual(["SOUNDS: key 252788, report 99"]);
  });

  it("finds a wrong match and a missed project, and nothing for a report without the section", async () => {
    const { scoreEuFunding } = await import("@/backend/eval/score");
    const report = sampleMarketReport();
    report.body.euFunding = { entries: [entry("Nuance", "NUANCE COMMUNICATIONS UK LIMITED", "SOUNDS", 260223)], searched: ["Nuance", "Cerence"] };
    expect(scoreEuFunding(report, key)).toMatchObject({ expected: 1, found: 0, missed: ["Cerence: SOUNDS"], wrongMatch: ["Nuance → NUANCE COMMUNICATIONS UK LIMITED (SOUNDS)"] });
    expect(scoreEuFunding(sampleMarketReport(), key)).toBeNull();
  });
});
