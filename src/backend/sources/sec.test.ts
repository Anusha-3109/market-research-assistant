import { describe, expect, it } from "vitest";
import { extractSection, SecClient } from "@/backend/sources/sec";
import { recordedFetch, type Recorded } from "@/backend/sources/test-helpers";

const UA = "Markavi test@example.com";

const routes: Recorded[] = [
  {
    match: "https://www.sec.gov/files/company_tickers.json",
    body: { "0": { cik_str: 1768267, ticker: "CRNC", title: "Cerence Inc." }, "1": { cik_str: 1840856, ticker: "SOUN", title: "SoundHound AI, Inc." } },
  },
  {
    match: "https://data.sec.gov/submissions/CIK0001768267.json",
    body: {
      filings: {
        recent: {
          accessionNumber: ["0001628280-26-032114", "0001768267-25-000050", "0001628280-26-005491"],
          form: ["8-K", "10-K", "8-K"],
          filingDate: ["2026-05-06", "2025-11-20", "2026-02-04"],
          reportDate: ["2026-05-06", "2025-09-30", ""],
          primaryDocument: ["crnc-20260506.htm", "crnc-20250930.htm", "crnc-20260204.htm"],
          primaryDocDescription: ["8-K", "10-K", "8-K"],
        },
      },
    },
  },
  {
    match: "https://www.sec.gov/Archives/edgar/data/1768267/000162828026032114/index.json",
    body: { directory: { item: [{ name: "crnc-20260506.htm" }, { name: "q2fy26cerenceaipressrele.htm" }, { name: "ex99-2.htm" }, { name: "R1.xml" }] } },
  },
  {
    match: "https://data.sec.gov/api/xbrl/companyfacts/CIK0001768267.json",
    body: {
      facts: {
        "us-gaap": {
          RevenueFromContractWithCustomerExcludingAssessedTax: {
            label: "Revenue",
            units: {
              USD: [
                { start: "2025-10-01", end: "2025-12-31", val: 115100000, accn: "0001768267-26-000010", fy: 2026, fp: "Q1", form: "10-Q", filed: "2026-02-05" },
                { start: "2025-10-01", end: "2025-12-31", val: 115100000, accn: "0001768267-26-000020", fy: 2026, fp: "Q2", form: "10-Q", filed: "2026-05-07" },
                { start: "2026-01-01", end: "2026-03-31", val: 64200000, accn: "0001768267-26-000020", fy: 2026, fp: "Q2", form: "10-Q", filed: "2026-05-07" },
              ],
            },
          },
        },
      },
    },
  },
];

const client = (calls: string[] = [], extra: Partial<ConstructorParameters<typeof SecClient>[0]> = {}) =>
  new SecClient({ userAgent: UA, fetchImpl: recordedFetch(routes, calls), minIntervalMs: 0, ...extra });

describe("SecClient", () => {
  it("needs an app name and contact email", () => {
    expect(() => new SecClient({ userAgent: "Markavi" })).toThrow(/contact email/);
  });

  it("finds a company by ticker, ignoring case and a leading $", async () => {
    expect(await client().lookupTicker("$crnc")).toEqual({ cik: "1768267", ticker: "CRNC", name: "Cerence Inc." });
    await expect(client().lookupTicker("NOPE")).rejects.toMatchObject({ failure: "no_results" });
  });

  it("lists filings of chosen forms with their addresses", async () => {
    const filings = await client().listFilings("1768267", ["8-K"]);
    expect(filings.map((f) => f.accessionNumber)).toEqual(["0001628280-26-032114", "0001628280-26-005491"]);
    expect(filings[0]).toMatchObject({
      form: "8-K",
      url: "https://www.sec.gov/Archives/edgar/data/1768267/000162828026032114/crnc-20260506.htm",
      folderUrl: "https://www.sec.gov/Archives/edgar/data/1768267/000162828026032114/",
    });
    expect(filings[1].reportDate).toBeNull();
  });

  it("finds the press releases in a filing", async () => {
    const [filing] = await client().listFilings("1768267", ["8-K"], 1);
    expect(await client().findPressReleases(filing)).toEqual([
      "https://www.sec.gov/Archives/edgar/data/1768267/000162828026032114/q2fy26cerenceaipressrele.htm",
      "https://www.sec.gov/Archives/edgar/data/1768267/000162828026032114/ex99-2.htm",
    ]);
  });

  it("returns reported revenue newest first, one figure per period from the latest filing", async () => {
    const figures = await client().reportedRevenue("1768267");
    expect(figures.map((f) => [f.end, f.value, f.accessionNumber])).toEqual([
      ["2026-03-31", 64200000, "0001768267-26-000020"],
      ["2025-12-31", 115100000, "0001768267-26-000020"],
    ]);
  });

  it("spaces requests to stay under SEC's rate limit", async () => {
    let clock = 0;
    const waits: number[] = [];
    const sec = client([], {
      minIntervalMs: 110,
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    });
    await Promise.all([sec.lookupTicker("CRNC"), sec.listFilings("1768267"), sec.reportedRevenue("1768267")]);
    expect(waits).toEqual([110, 110]);
  });
});

describe("extractSection", () => {
  const tenK = [
    "Item 1. Business",
    "Overview",
    "We build voice assistants for cars.",
    "Competition",
    "The market for automotive voice AI is competitive. We compete with large technology companies such as Google, Amazon and Apple,",
    "with voice specialists such as SoundHound, and with automakers that build assistants themselves.",
    "We believe we compete on accuracy, languages, edge capability and integration with automaker programs over many years of work.",
    "Intellectual Property",
    "We hold patents.",
  ].join("\n");

  it("cuts out the Competition section and stops at the next heading", () => {
    const section = extractSection(tenK, "Competition");
    expect(section).toMatch(/^The market for automotive voice AI is competitive/);
    expect(section).toMatch(/SoundHound/);
    expect(section).not.toMatch(/Intellectual Property|patents/);
  });

  it("returns null when the heading is missing", () => {
    expect(extractSection("No such heading here", "Competition")).toBeNull();
  });

  it("reads on across a page break (a page number and \"Table of Contents\") inside the section", () => {
    // Cerence's 10-K: SoundHound is named after a page break in its Competition section.
    const paged = [
      "Competition",
      "The in-vehicle AI space is competitive. Today, we face competition from three types of organizations, each described below with the ways we win against them in automaker programs.",
      "7",
      "",
      "Table of Contents",
      "",
      "Small, focused competitors. We compete directly with certain companies, including SoundHound in the U.S.",
      "Research and Development",
      "We maintain engineering centers.",
    ].join("\n");
    const section = extractSection(paged, "Competition");
    expect(section).toMatch(/including SoundHound in the U\.S\./);
    expect(section).not.toMatch(/Table of Contents|engineering centers/);
  });
});

describe("SEC full-text search and filing sections", () => {
  const ftsRoute: Recorded = {
    match: "https://efts.sec.gov/LATEST/search-index?",
    body: {
      hits: {
        hits: [
          { _id: "0001628280-25-053372:crnc-20250930.htm", _source: { ciks: ["0001768267"], display_names: ["Cerence Inc.  (CRNC)  (CIK 0001768267)"], form: "10-K", file_type: "10-K", file_date: "2025-11-20" } },
          { _id: "0001628280-26-076514:crnc-20260930.htm", _source: { ciks: ["0001768267"], display_names: ["Cerence Inc.  (CRNC)  (CIK 0001768267)"], form: "10-K", file_type: "10-K", file_date: "2026-12-01" } },
          { _id: "0001628280-26-076514:ex21.htm", _source: { ciks: ["0001768267"], display_names: ["Cerence Inc.  (CRNC)  (CIK 0001768267)"], form: "10-K", file_type: "EX-21.1", file_date: "2026-12-01" } },
          { _id: "0001628280-26-076514:crnc-20260930.htm", _source: { ciks: ["0001768267"], display_names: ["Cerence Inc.  (CRNC)  (CIK 0001768267)"], form: "10-K", file_type: "10-K", file_date: "2026-12-01" } },
        ],
      },
    },
  };

  it("lists main documents only, newest first, one per filing, with the company's name and address", async () => {
    const calls: string[] = [];
    const sec = new SecClient({ userAgent: UA, fetchImpl: recordedFetch([ftsRoute], calls), minIntervalMs: 0 });
    const hits = await sec.searchFilings('"SoundHound"', ["10-K"], "2025-06-01");
    expect(hits).toEqual([
      expect.objectContaining({ cik: "1768267", company: "Cerence Inc.", accessionNumber: "0001628280-26-076514", filedOn: "2026-12-01", url: "https://www.sec.gov/Archives/edgar/data/1768267/000162828026076514/crnc-20260930.htm" }),
      expect.objectContaining({ accessionNumber: "0001628280-25-053372", filedOn: "2025-11-20" }),
    ]);
    expect(calls[0]).toContain("q=%22SoundHound%22");
    expect(calls[0]).toContain("forms=10-K");
  });

  it("reads a section from the whole document, beyond what a page read keeps", async () => {
    const url = "https://www.sec.gov/Archives/edgar/data/1768267/000162828026076514/crnc-20260930.htm";
    const long = `<html><body><p>${"Business text. ".repeat(6000)}</p><p>Competition</p><p>We compete with voice specialists such as SoundHound and with large technology companies. Buyers compare accuracy, languages, price and how easily the assistant fits into their own products and cloud services, and they often run several vendors side by side before choosing one.</p><p>Employees</p><p>We have staff.</p></body></html>`;
    const sec = new SecClient({ userAgent: UA, fetchImpl: recordedFetch([{ match: url, body: long }]), minIntervalMs: 0 });
    const section = await sec.readSection(url, "Competition");
    expect(section?.text).toContain("such as SoundHound");
    expect(section?.text).not.toContain("We have staff");
    expect(await sec.readSection(url, "Seasonality")).toBeNull();
  });
});
