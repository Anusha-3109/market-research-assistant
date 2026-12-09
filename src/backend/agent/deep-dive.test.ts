import type { Client } from "@libsql/client";
import { MemorySaver } from "@langchain/langgraph";
import { beforeEach, describe, expect, it } from "vitest";
import { BudgetedSources } from "@/backend/agent/common";
import { latestQuarters, tickerFrom, type DeepDiveReviewRequest } from "@/backend/agent/deep-dive";
import { ResearchRunner } from "@/backend/agent/runner";
import { FakeSources, ScriptedModel, type FakeData, type Script } from "@/backend/agent/test-fakes";
import { openDatabase } from "@/backend/db";
import { checkReport } from "@/backend/report/check";
import type { DeepDiveReport } from "@/backend/report/schema";
import { ReportStore } from "@/backend/report/store";
import type { ReportedFigure } from "@/backend/sources/sec";

const BASE = "https://www.sec.gov/Archives/edgar/data/1768267";
const filing = (acc: string, form: string, filingDate: string, doc: string) => ({
  cik: "1768267",
  accessionNumber: acc,
  form,
  filingDate,
  reportDate: null,
  primaryDocument: doc,
  description: null,
  url: `${BASE}/${acc.replace(/-/g, "")}/${doc}`,
  folderUrl: `${BASE}/${acc.replace(/-/g, "")}/`,
});

const fig = (start: string, end: string, value: number, acc: string, form = "10-Q"): ReportedFigure => ({
  concept: "RevenueFromContractWithCustomerExcludingAssessedTax",
  label: "Revenue",
  value,
  unit: "USD",
  start,
  end,
  form,
  filed: "2026-05-07",
  accessionNumber: acc,
  fiscalYear: 2026,
  fiscalPeriod: "Q2",
});

const tenK = filing("0001-25-000001", "10-K", "2025-11-20", "crnc-10k.htm");
const q2 = filing("0001-26-000020", "10-Q", "2026-05-07", "crnc-q2.htm");
const q1 = filing("0001-26-000010", "10-Q", "2026-02-05", "crnc-q1.htm");
const eightK = filing("0001-26-000005", "8-K", "2026-02-04", "crnc-8k.htm");
const releaseUrl = `${eightK.folderUrl}q1pressrelease.htm`;

const data: FakeData = {
  company: { cik: "1768267", ticker: "CRNC", name: "Cerence Inc." },
  filings: [q2, eightK, q1, tenK],
  revenue: [
    fig("2025-10-01", "2026-03-31", 179300000, q2.accessionNumber), // six months: not a quarter
    fig("2026-01-01", "2026-03-31", 64200000, q2.accessionNumber),
    fig("2025-10-01", "2025-12-31", 115100000, q1.accessionNumber),
  ],
  pressReleases: { [eightK.accessionNumber]: [releaseUrl] },
  documents: {
    [releaseUrl]: {
      title: "q1pressrelease",
      text:
        "Cerence AI Reports First Quarter Fiscal 2026 Results.\nRevenue of $115.1 million, including $49.5 million from a patent license.\n" +
        "BYD will use Cerence xUI to power its conversational in-car AI assistant.\nA major Japanese automaker selected Cerence xUI.",
    },
    [tenK.url]: {
      title: "10-K",
      text:
        "Item 1. Business\nCompetition\nThe automotive cognitive assistance market is competitive. We compete with large technology companies such as Amazon, Apple and Google, " +
        "with voice specialists such as SoundHound, and with automakers that build assistants themselves. We believe we compete on accuracy and languages.\n" +
        "Intellectual Property\nWe hold patents.",
    },
  },
  searches: {
    "customer selects": [
      {
        url: "https://news.test/vw",
        title: "VW picks Cerence",
        snippet: "Volkswagen's IDA runs on Cerence with ChatGPT on top.",
        published: "2026-03-01",
      },
    ],
    partnership: [
      {
        url: "https://news.test/msft",
        title: "Cerence and Microsoft",
        snippet: "Cerence and Microsoft partner on a mobile work agent.",
        published: "2026-08-13",
      },
    ],
    "cerence inc. qualcomm": [
      { url: "https://news.test/qcom", title: "Qualcomm", snippet: "Cerence runs CaLLM Edge on Qualcomm chips.", published: null },
    ],
  },
};

const sourceIn = (user: string, contains: string) => {
  const blocks = user.split("<untrusted_content").slice(1);
  const block = blocks.find((b) => b.includes(contains));
  return block?.match(/source="(S\d+)"/)?.[1] ?? "S0";
};

function script(overrides: Partial<Script> = {}): Script {
  return {
    one_off_revenue: (user) => ({
      items: [
        {
          label: "Patent license payment",
          amountUsdMillions: 49.5,
          quarterEnd: "2025-12-31",
          sourceRef: sourceIn(user, "patent license"),
          quote: "including $49.5 million from a patent license",
        },
      ],
    }),
    competition_section: (user) => ({
      companies: [
        { company: "Google", type: "competitor", note: null, sourceRef: sourceIn(user, "Competition"), quote: "Amazon, Apple and Google" },
        {
          company: "SoundHound",
          type: "competitor",
          note: "Voice specialist",
          sourceRef: sourceIn(user, "Competition"),
          quote: "voice specialists such as SoundHound",
        },
      ],
    }),
    // From the earnings releases only (S…).
    customers_partners_events: (user) => ({
      relationships: [],
      customerWins: [
        {
          customerName: "BYD",
          customerDescription: "BYD",
          product: "xUI",
          date: null,
          sourceRef: sourceIn(user, "BYD"),
          quote: "BYD will use Cerence xUI",
        },
        {
          customerName: null,
          customerDescription: "A major Japanese automaker",
          product: "xUI",
          date: null,
          sourceRef: sourceIn(user, "Japanese"),
          quote: "A major Japanese automaker selected Cerence xUI",
        },
      ],
      events: [],
    }),
    // From the news results only (R…).
    customers_partners_events_news: () => ({
      relationships: [
        {
          company: "Microsoft",
          type: "partner",
          note: null,
          sourceRef: "R2",
          quote: "Cerence and Microsoft partner on a mobile work agent",
        },
      ],
      customerWins: [],
      events: [
        {
          date: "2026-08-13",
          type: "partnership",
          claim: "Cerence and Microsoft announced a mobile work agent",
          sourceRef: "R2",
          quote: "partner on a mobile work agent",
        },
      ],
    }),
    classify_added_company: () => ({
      relationship: {
        company: "Qualcomm",
        type: "supplier",
        note: null,
        sourceRef: "R1",
        quote: "Cerence runs CaLLM Edge on Qualcomm chips",
      },
    }),
    openings_and_risks: () => ({
      smallCompany: [{ text: "Evaluation tools for automakers comparing assistants.", basedOn: ["F4", "F5"] }],
      largeCompanyOnly: [{ text: "Full assistants across many automaker programs.", basedOn: ["F6"] }],
      risks: [{ text: "Revenue swings with one-off license payments.", basedOn: ["F2", "F3", "D1"] }],
    }),
    ...overrides,
  } as Script;
}

let db: Client;
let saver: MemorySaver;
beforeEach(async () => {
  db = await openDatabase(":memory:");
  saver = new MemorySaver();
});

function makeRunner(s: Script = script(), d: FakeData = data) {
  const models = new Map<string, ScriptedModel>();
  const runner = new ResearchRunner({
    db,
    checkpointer: saver,
    makeDeps: async (runId, { recorder, budget }) => {
      if (!models.has(runId)) models.set(runId, new ScriptedModel(s, recorder, runId, () => budget.check("model")));
      return {
        sources: new BudgetedSources(new FakeSources(d, recorder, runId), budget),
        model: models.get(runId)!,
        now: () => new Date("2026-11-30T12:00:00Z"),
      };
    },
  });
  return { runner, models };
}

const input = { company: "Cerence (CRNC)", market: "In-car voice AI" };

describe("deep-dive workflow", () => {
  it("reads revenue from SEC data, keeps the one-off apart and works out recurring revenue by code", async () => {
    const { runner } = makeRunner();
    const first = await runner.start("deep_dive", input);
    expect(first.status).toBe("waiting_review");
    const done = await runner.resume(first.runId, { action: "approve" });
    const report = done.report as DeepDiveReport;
    expect(report.body.revenue.map((r) => [r.period, r.type, r.amount])).toEqual([
      ["quarter ending 2026-03-31", "unknown", 64.2],
      ["quarter ending 2025-12-31", "unknown", 115.1],
      ["quarter ending 2025-12-31", "one_off", 49.5],
    ]);
    expect(report.body.derived).toEqual([
      expect.objectContaining({ amount: 65.6, unit: "USD million", formula: "F2 − F3 = 115.1 − 49.5", inputs: ["F2", "F3"] }),
    ]);
    const revenueSource = report.sources.find((s) => s.id === report.body.revenue[0].fact.sourceIds[0]);
    expect(revenueSource).toMatchObject({ type: "sec_filing", official: true, sec: { form: "10-Q", accessionNumber: q2.accessionNumber } });
  });

  it("adds the EU-funded projects of the company from CORDIS, with a CORDIS source, and says when there are none", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const { toProject } = await import("@/backend/sources/cordis");
    const sounds = toProject(JSON.parse(readFileSync(path.join(__dirname, "../sources/fixtures/cordis-project-sounds.json"), "utf8")));

    const { runner } = makeRunner(script(), { ...data, cordis: [sounds] });
    const first = await runner.start("deep_dive", input);
    const done = await runner.resume(first.runId, { action: "approve" });
    const eu = (done.report as DeepDiveReport).body.euFunding!;
    expect(eu.entries[0]).toMatchObject({ organisation: "CERENCE GMBH", euContribution: 252788.4, project: { acronym: "SOUNDS" } });
    const source = done.report!.sources.find((s) => s.id === eu.entries[0].fact.sourceIds[0]);
    expect(source).toMatchObject({ type: "eu_project", url: "https://cordis.europa.eu/project/id/956369" });

    const { runner: without } = makeRunner();
    const first2 = await without.start("deep_dive", input);
    const done2 = await without.resume(first2.runId, { action: "approve" });
    expect((done2.report as DeepDiveReport).body.euFunding).toMatchObject({ entries: [] });
    expect((done2.pending as { dropped?: string[] }).dropped?.join(" ")).toMatch(/No EU-funded projects were found for/);
  });

  it("sorts companies into competitors and partners, and never names an unnamed customer", async () => {
    const { runner } = makeRunner();
    const first = await runner.start("deep_dive", input);
    const review = first.pending as DeepDiveReviewRequest;
    expect(review.relationships.map((r) => [r.company, r.type])).toEqual([
      ["Google", "competitor"],
      ["SoundHound", "competitor"],
      ["Microsoft", "partner"],
    ]);
    expect(review.customerWins).toEqual([
      expect.objectContaining({ customer: "BYD", named: true }),
      expect.objectContaining({ customer: "A major Japanese automaker", named: false }),
    ]);
  });

  it("applies the review: remove, relabel, and add a company found in the news", async () => {
    const { runner } = makeRunner();
    const first = await runner.start("deep_dive", input);
    const second = await runner.resume(first.runId, {
      action: "approve",
      remove: [0],
      relabel: [{ index: 2, type: "supplier" }],
      add: ["Qualcomm"],
    });
    const review = second.pending as DeepDiveReviewRequest;
    expect(review.kind).toBe("review"); // shown again with the added company
    expect(review.relationships.map((r) => [r.company, r.type])).toEqual([
      ["SoundHound", "competitor"],
      ["Microsoft", "supplier"],
      ["Qualcomm", "supplier"],
    ]);
    const third = await runner.resume(first.runId, { action: "approve" });
    expect(third.pending).toMatchObject({ kind: "save" });
    const done = await runner.resume(first.runId, { save: true });
    expect(done.status).toBe("done");
    const saved = (await new ReportStore(db).loadReport(first.runId)) as DeepDiveReport;
    expect(checkReport(saved).ok).toBe(true);
    expect(saved.body.openings.smallCompany).toHaveLength(1);
    expect(saved.body.risks[0].basedOn).toContain("D1");
  });

  it("reads releases and news in separate calls, keeps a customer named only in a release, and keeps a company named in both once", async () => {
    const seen: { releases: string; news: string } = { releases: "", news: "" };
    const split = script({
      customers_partners_events: (user) => {
        seen.releases = user;
        return {
          relationships: [{ company: "Volkswagen", type: "customer", note: null, sourceRef: sourceIn(user, "BYD"), quote: "BYD will use Cerence xUI" }],
          customerWins: [],
          events: [],
        };
      },
      customers_partners_events_news: (user) => {
        seen.news = user;
        return {
          relationships: [
            { company: "Volkswagen", type: "customer", note: null, sourceRef: sourceIn(seen.releases, "BYD"), quote: "BYD will use Cerence xUI" },
            { company: "Microsoft", type: "partner", note: null, sourceRef: "R2", quote: "Cerence and Microsoft partner on a mobile work agent" },
          ],
          customerWins: [],
          events: [],
        };
      },
    });
    const { runner } = makeRunner(split);
    const first = await runner.start("deep_dive", input);
    expect(seen.releases).toContain("earnings release, 8-K filed");
    expect(seen.releases).not.toContain("News results:");
    expect(seen.news).toContain("News results:");
    expect(seen.news).not.toContain("earnings release, 8-K filed"); // no release text in the news call
    const names = (first.pending as DeepDiveReviewRequest).relationships.map((r) => `${r.company}:${r.type}`);
    expect(names.filter((n) => n === "Volkswagen:customer")).toHaveLength(1); // named in both calls, kept once
    expect(names).toContain("Microsoft:partner");
  });

  it("takes out a customer name the quote does not contain, and keeps the win unnamed", async () => {
    const guessing = script({
      customers_partners_events: (user) => ({
        relationships: [],
        customerWins: [
          {
            customerName: "Toyota",
            customerDescription: "A major Japanese automaker",
            product: "xUI",
            date: null,
            sourceRef: sourceIn(user, "Japanese"),
            quote: "A major Japanese automaker selected Cerence xUI",
          },
        ],
        events: [],
      }),
    });
    const { runner } = makeRunner(guessing);
    const first = await runner.start("deep_dive", input);
    const second = await runner.resume(first.runId, { action: "approve" });
    const report = second.report as DeepDiveReport;
    expect(report.body.customerWins).toEqual([
      expect.objectContaining({ customerName: null, customerDescription: "A major Japanese automaker" }),
    ]);
    expect((second.pending as { removed: string[] }).removed.join(" ")).toMatch(/Fixed: Customer "Toyota" is not named in its quote/);
  });

  it("refuses a company given without a ticker before anything runs", async () => {
    const { runner, models } = makeRunner();
    await expect(runner.start("deep_dive", { company: "Cerence Inc", market: "voice" })).rejects.toThrow(/stock ticker/);
    expect(models.size).toBe(0); // no run was created, no model was asked
  });
});

describe("helpers", () => {
  it.each([
    ["Cerence (CRNC)", "CRNC"],
    ["crnc", "CRNC"],
    ["$SOUN", "SOUN"],
    ["SoundHound AI ( soun )", "SOUN"],
    ["Cerence Inc", null],
  ])("tickerFrom(%s) = %s", (text, ticker) => {
    expect(tickerFrom(text)).toBe(ticker);
  });

  it("picks quarterly figures, newest first, one per quarter", () => {
    const quarters = latestQuarters(data.revenue!, 4);
    expect(quarters.map((q) => q.end)).toEqual(["2026-03-31", "2025-12-31"]);
  });
});

describe("competitors named in other companies' annual reports", () => {
  const otherTenK = "https://www.sec.gov/Archives/edgar/data/1840856/000184085626000006/soun-20251231.htm";
  const withoutSection: FakeData = {
    ...data,
    documents: {
      ...data.documents,
      [tenK.url]: { title: "10-K", text: "Item 1. Business\nOverview\nWe make in-car assistants for automakers around the world.\nEmployees\nWe have staff." },
      [otherTenK]: {
        title: "SoundHound 10-K",
        text: "Item 1. Business\nCompetition\nThe voice AI market is competitive. We compete with Cerence and with large technology companies.\nEmployees\nWe have staff.",
      },
    },
    filingSearch: {
      '"Cerence"': [
        { cik: "1768267", company: "Cerence Inc.", form: "10-K", accessionNumber: tenK.accessionNumber, filedOn: "2025-11-20", url: tenK.url }, // its own: skipped
        { cik: "1840856", company: "SoundHound AI, Inc.", form: "10-K", accessionNumber: "0001840856-26-000006", filedOn: "2026-03-02", url: otherTenK },
      ],
    },
  };

  it("adds the company whose own Competition section names it, quoting that sentence", async () => {
    const { runner } = makeRunner(script(), withoutSection);
    const first = await runner.start("deep_dive", input);
    const review = first.pending as DeepDiveReviewRequest;
    const added = review.relationships.find((r) => r.company === "SoundHound AI, Inc.");
    expect(added).toMatchObject({ type: "competitor", quote: "We compete with Cerence and with large technology companies." });
    const done = await runner.resume(first.runId, { action: "approve" });
    const report = done.report as DeepDiveReport;
    const rel = report.body.relationships.find((r) => r.company === "SoundHound AI, Inc.")!;
    expect(report.sources.find((s) => s.id === rel.fact.sourceIds[0])).toMatchObject({
      title: "SoundHound AI, Inc. 10-K filed 2026-03-02, Competition section",
      official: true,
      sec: { form: "10-K", accessionNumber: "0001840856-26-000006" },
    });
  });

  it("adds nothing when the other report does not name the company in its Competition section", async () => {
    const noMention: FakeData = {
      ...withoutSection,
      documents: { ...withoutSection.documents, [otherTenK]: { title: "SoundHound 10-K", text: "Item 1. Business\nCompetition\nWe compete with large technology companies. Buyers compare accuracy, languages, price and how easily the assistant fits into their own products and cloud services, and they often run several vendors side by side.\nEmployees\nCerence is not named here." } },
    };
    const { runner } = makeRunner(script(), noMention);
    const first = await runner.start("deep_dive", input);
    expect((first.pending as DeepDiveReviewRequest).relationships.map((r) => r.company)).not.toContain("SoundHound AI, Inc.");
  });
});
