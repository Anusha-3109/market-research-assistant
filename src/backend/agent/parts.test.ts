import { describe, expect, it } from "vitest";
import { DEFAULT_LIMITS, LimitReachedError, RunBudget } from "@/backend/agent/budget";
import { checkAndRepair, repairBeforeRemoval } from "@/backend/agent/common";
import { ScriptedModel } from "@/backend/agent/test-fakes";
import { amountInQuote, emptyEvidence, Evidence, matchQuote, quoteFound, sameSite, siteOf } from "@/backend/agent/evidence";
import { openDatabase } from "@/backend/db";
import { checkReport } from "@/backend/report/check";
import { cerenceDeepDive } from "@/backend/report/fixtures";
import { UsageRecorder } from "@/backend/usage/recorder";

describe("quoteFound", () => {
  const page = "## Plans\n**Team-Tarif für 5 Nutzer:** 49,99 €\nVerfügbar in [ganz Deutschland](https://x.test).";
  it.each([
    ["Team-Tarif für 5 Nutzer: 49,99 €", true],
    ["verfügbar in ganz deutschland", true],
    ["“Team-Tarif für 5 Nutzer …  ganz Deutschland”", true],
    ["Verfügbar in ganz Österreich", false],
    ["49", false], // too short to mean anything
  ])("%s → %s", (quote, found) => {
    expect(quoteFound(quote, page)).toBe(found);
  });
});

describe("sites", () => {
  it("treats subdomains of one site as the same site", () => {
    expect(siteOf("https://investors.cerence.com/news")).toBe("cerence.com");
    expect(siteOf("https://shop.example.co.uk/")).toBe("example.co.uk");
    expect(sameSite("https://www.protokolla.test/preise", "https://protokolla.test/")).toBe(true);
    expect(sameSite("https://protokolla-review.test/", "https://protokolla.test/")).toBe(false);
  });
});

describe("Evidence", () => {
  it("gives out IDs, keeps one source per URL and drops facts whose quote is not in the text", () => {
    const e = new Evidence(emptyEvidence(), () => new Date("2026-11-30T12:00:00Z"));
    const s1 = e.addSource(
      { url: "https://a.test/", title: "A", text: "Alpha sells an AI meeting assistant." },
      { type: "company_site", official: true },
    );
    const again = e.addSource({ url: "https://a.test/", title: "A", text: "More text." }, { type: "company_site", official: true });
    expect([s1, again]).toEqual(["S1", "S1"]);
    // An Internet Archive copy links to the copy; its site stays the page's own.
    const archive = new Evidence(emptyEvidence());
    const copy = archive.addSource(
      { url: "https://b.test/de", title: "B (Internet Archive copy from 2026-11-01)", text: "Beta.", archived: { url: "https://web.archive.org/web/20261101000000/https://b.test/de" } },
      { type: "company_site", official: true },
    );
    expect(archive.source(copy)).toMatchObject({ url: "https://web.archive.org/web/20261101000000/https://b.test/de", site: "b.test" });
    expect(e.fact("Alpha sells an AI meeting assistant", s1, "sells an AI meeting assistant")?.id).toBe("F1");
    expect(e.fact("Alpha is cheap", s1, "the cheapest in town")).toBeNull();
    expect(e.fact("Unknown source", "S9", "x")).toBeNull();
    expect(e.snapshot().dropped).toHaveLength(2);
    expect(e.snapshot().ids).toMatchObject({ S: 1, F: 1 });
  });
});

describe("checkAndRepair", () => {
  it("leaves a valid report unchanged", () => {
    const { report, removed } = checkAndRepair(cerenceDeepDive());
    expect(removed).toEqual([]);
    expect(report).toEqual(cerenceDeepDive());
  });

  it("removes broken entries and dangling references, so the result passes the checker", () => {
    const broken = cerenceDeepDive();
    broken.body.revenue[0].fact.sourceIds = []; // F1 has no source → the line goes
    broken.body.customerWins[1].customerName = "Toyota"; // guessed name → the win goes
    const { report, removed } = checkAndRepair(broken);
    expect(checkReport(report).ok).toBe(true);
    expect((report as typeof broken).body.revenue.map((r) => r.fact.id)).toEqual(["F2", "F3"]);
    // D1 used F1; it keeps only F2. The risk A3 keeps its other references.
    expect((report as typeof broken).body.derived[0].inputs).toEqual(["F2"]);
    expect(removed.join(" | ")).toMatch(/Q1 FY2026 revenue was \$115\.1M.*no source/);
    expect(removed.join(" | ")).toMatch(/major Japanese automaker.*quote does not name it/);
  });
});

describe("RunBudget", () => {
  it("counts paid searches, pages, model calls, cost and time from the usage record", async () => {
    const db = await openDatabase(":memory:");
    const recorder = new UsageRecorder(db);
    const budget = new RunBudget(db, "r1", { ...DEFAULT_LIMITS, searches: 2, costUsd: 0.01 });
    const save = (kind: "search" | "page_read" | "model", provider: string, cost = 0) =>
      recorder.save({ runId: "r1", step: "x", kind, provider }, { costUsd: cost, costSource: "reported" }, 1000);
    await save("search", "firecrawl");
    await save("search", "sec_edgar"); // free: not counted
    await save("search", "firecrawl (cache)"); // cache hit: not counted
    await save("model", "openrouter", 0.004);
    expect(await budget.spend()).toEqual({ searches: 1, pageReads: 0, modelCalls: 1, costUsd: 0.004, activeMs: 4000 });
    await budget.check("search");
    await save("search", "tavily");
    await expect(budget.check("search")).rejects.toThrow(LimitReachedError);
    await expect(budget.check("page_read")).resolves.toBeUndefined();
    await save("model", "openrouter", 0.007);
    await expect(budget.check("model")).rejects.toThrow(/cost limit \(\$0\.01\)/);
  });
});

describe("amountInQuote", () => {
  it.each([
    [49.99, "Team-Tarif: 49,99 € pro Monat", true],
    [49.99, "Team plan: €49.99 a month", true],
    [1200.5, "Total 1.200,50 EUR", true],
    [1200.5, "Total $1,200.50", true],
    [5.99, "Jetzt registrieren und bis zu 120€ Rabatt für 2 Monate erhalten", false],
    [120, "bis zu 120€ Rabatt", true],
  ])("%s in %s → %s", (amount, quote, found) => {
    expect(amountInQuote(amount, quote)).toBe(found);
  });
});

describe("rankCandidates", () => {
  it("merges names of one company, ranks by results mentioning it, and drops companies no result names", async () => {
    const { rankCandidates } = await import("@/backend/agent/market");
    const ranked = rankCandidates(
      [
        { name: "Fireflies", website: null, resultRefs: ["R4"] },
        { name: "Otter.ai Inc", website: "https://otter.ai/", resultRefs: ["R2", "R3"] },
        { name: "Otter.ai", website: null, resultRefs: ["R5"] },
        { name: "Invented Co", website: null, resultRefs: ["R99"] },
        { name: "Sembly", website: null, resultRefs: ["R1"] },
      ],
      ["R1", "R2", "R3", "R4", "R5"],
    );
    expect(ranked).toEqual([
      { name: "Otter.ai", website: "https://otter.ai/" }, // 3 results
      { name: "Sembly", website: null }, // 1 result, first in the list
      { name: "Fireflies", website: null }, // 1 result, later
    ]);
  });

  it("gives a company its own site from a result on that site, never a directory or another company's page", async () => {
    const { rankCandidates } = await import("@/backend/agent/market");
    const urls: Record<string, string> = {
      R1: "https://tldv.io/blog/best-ai-meeting-assistants/", // tl;dv's own blog names tl;dv and Otter
      R2: "https://www.crunchbase.com/organization/otter-ai",
      R3: "https://www.heidihealth.com/de/",
    };
    const ranked = rankCandidates(
      [
        { name: "tl;dv", website: null, resultRefs: ["R1"] },
        { name: "Otter.ai", website: null, resultRefs: ["R1", "R2"] },
        { name: "Heidi AI", website: null, resultRefs: ["R3"] },
      ],
      ["R1", "R2", "R3"],
      ["R1", "R2", "R3"],
      (ref) => urls[ref],
    );
    expect(ranked).toEqual([
      { name: "Otter.ai", website: null }, // no result on otter.ai: found later by search
      { name: "tl;dv", website: null, site: "https://tldv.io/" },
      { name: "Heidi AI", website: null, site: "https://www.heidihealth.com/" },
    ]);
  });

  it("matches a brand's address, and not a short name inside another word", async () => {
    const { brandVariants, siteOfBrand } = await import("@/backend/agent/market");
    expect(brandVariants("Heidi AI")).toEqual(["heidiai", "heidi"]);
    expect(siteOfBrand("https://www.meetjamie.ai/de/", "Jamie")).toBe(true);
    expect(siteOfBrand("https://sally.io/", "Sally")).toBe(true);
    expect(siteOfBrand("https://www.canada.ca/", "Ada")).toBe(false);
    expect(siteOfBrand("https://ada.cx/", "Ada")).toBe(true);
    expect(siteOfBrand("https://tandemhealth.ai/de/", "Tandem Health / Eterno")).toBe(true);
    expect(siteOfBrand("https://eterno.health/", "Tandem Health (Eterno)")).toBe(true);
    expect(siteOfBrand("https://example.com/watermelon-review", "Watermelon")).toBe(false);
  });

  it("puts companies from a search for the country before global names, and never takes a Tavily profile as a website", async () => {
    const { rankCandidates } = await import("@/backend/agent/market");
    const ranked = rankCandidates(
      [
        { name: "GlobalScribe", website: "https://globalscribe.com/", resultRefs: ["R3", "R4"] },
        { name: "Heidi", website: "https://tavily.com/knowledge/company/abc", resultRefs: ["R2"] },
      ],
      ["R1", "R2", "R3", "R4"],
      ["R1", "R2"],
    );
    expect(ranked).toEqual([
      { name: "Heidi", website: null }, // named by a search for the country, though by fewer results
      { name: "GlobalScribe", website: "https://globalscribe.com/" },
    ]);
  });
});

describe("repairBeforeRemoval", () => {
  it("makes no model call when nothing needs repair", async () => {
    const model = new ScriptedModel({});
    const { report, fixed } = await repairBeforeRemoval(cerenceDeepDive(), model);
    expect(fixed).toEqual([]);
    expect(model.calls).toEqual([]);
    expect(report).toEqual(cerenceDeepDive());
  });

  it("re-links analysis the model can support, and leaves the rest for removal", async () => {
    const draft = cerenceDeepDive();
    draft.body.risks[0].basedOn = ["F99"]; // points at nothing
    draft.body.openings.smallCompany[0].basedOn = []; // points at nothing
    const model = new ScriptedModel({
      repair_analysis: () => ({
        links: [
          { id: "A3", basedOn: ["F2", "F42"] }, // F42 does not exist: ignored
          { id: "A1", basedOn: [] }, // no supporting fact
        ],
      }),
    });
    const { report, fixed } = await repairBeforeRemoval(draft, model);
    expect(model.calls[0].user).toMatch(/A1: Evaluation tools/);
    expect(fixed).toEqual([expect.stringMatching(/was linked to the facts it rests on \(F2\)/)]);
    const final = checkAndRepair(report);
    expect((final.report as typeof draft).body.risks[0].basedOn).toEqual(["F2"]);
    expect((final.report as typeof draft).body.openings.smallCompany).toEqual([]);
    expect(final.removed.join(" ")).toMatch(/Evaluation tools/);
  });
});

describe("quotes against real page text", () => {
  it("ignores spacing, since pages often run sentences together", () => {
    expect(quoteFound("Memoro schreibt das Protokoll. Fertige Protokolle in Minuten", "Memoro schreibt das Protokoll.Fertige Protokolle in Minuten.")).toBe(true);
    expect(quoteFound("Memoro schreibt das Gedicht", "Memoro schreibt das Protokoll.")).toBe(false);
  });

  it("accepts a quote taken from the page title, which the model is shown", () => {
    const e = new Evidence(emptyEvidence());
    const s = e.addSource({ url: "https://demo.test/", title: "Demodesk: AI Meeting Assistant for Sales Teams", text: "Book a demo." }, { type: "company_site", official: true });
    expect(e.fact("Demodesk sells an AI meeting assistant", s, "AI Meeting Assistant for Sales Teams")).not.toBeNull();
  });
});

describe("country checks", () => {
  it.each([
    ["Data stays in the EU", true],
    ["Maximale Datensicherheit durch Hosting in Deutschland oder on-premises.", true],
    ["Parishébergement, sauvegardes à Francfort", true],
    ["Built in Germany, GDPR-native, ISO 27001 certified.", false], // says where the company is
    ["Für Teams in ganz Deutschland", false],
    ["Über 1.000 Kunden in Deutschland nutzen Sally", false],
  ])("onlyAboutHosting(%s) = %s", async (quote, expected) => {
    const { onlyAboutHosting } = await import("@/backend/agent/market");
    expect(onlyAboutHosting(quote)).toBe(expected);
  });

  it.each([
    ["https://www.tucan.ai/de/", true],
    ["https://www.tucan.ai/de-de/preise", true],
    ["https://protokolla.de/", true],
    ["https://www.meetjamie.ai/", false],
    ["https://www.example.com/en/", false],
    ["https://www.example.com/design/", false],
  ])("countryVersion(%s, Germany) = %s", async (url, expected) => {
    const { countryVersion } = await import("@/backend/agent/market");
    expect(countryVersion(url, "Germany")).toBe(expected);
  });

  it("finds a site's country version: a linked /de/ section first, else the usual address", async () => {
    const { countryPathVersion } = await import("@/backend/agent/market");
    const page = "Home [Deutsch](https://www.watermelon.ai/de/blog/x) [Other](https://other.test/de/)";
    expect(countryPathVersion(page, "https://www.watermelon.ai/", "Germany")).toBe("https://www.watermelon.ai/de/");
    expect(countryPathVersion("no links", "https://trengo.com/", "Netherlands")).toBe("https://trengo.com/nl/");
    expect(countryPathVersion("", "https://www.tucan.ai/de/", "Germany")).toBeNull(); // already the country version
  });

  it("gives the two-letter country code search services rank by", async () => {
    const { countryCode } = await import("@/backend/agent/countries");
    expect(countryCode("Germany")).toBe("DE");
    expect(countryCode("the Netherlands")).toBe("NL");
    expect(countryCode("United Kingdom")).toBe("GB");
    expect(countryCode("Atlantis")).toBeNull();
  });

  it("takes a price per seat per month as per month, not per unit, only when its quote states the month", async () => {
    const { periodFromQuote } = await import("@/backend/agent/market");
    const price = (quote: string, period: "per_unit" | "per_month" | "per_year" = "per_unit") => periodFromQuote({ plan: "Team", amount: 33, currency: "EUR", period, quote }).period;
    expect(price("€33/seat/mo.")).toBe("per_month");
    expect(price("33 € pro Nutzer / Monat")).toBe("per_month");
    expect(price("€ 33 per gebruiker per maand")).toBe("per_month");
    // A fee per use stays per unit, also when it is billed monthly.
    expect(price("€ 0.30 per gesprek")).toBe("per_unit");
    expect(price("€0.30 per conversation, billed monthly")).toBe("per_unit");
    expect(price("$0.04 per audio hour")).toBe("per_unit");
    // Only per_unit is corrected; a yearly price that mentions a monthly one keeps its period.
    expect(price("€396/year (€33/mo.)", "per_year")).toBe("per_year");
  });

  it("knows the country's currency", async () => {
    const { countryCurrency } = await import("@/backend/agent/countries");
    expect(countryCurrency("Germany")).toBe("EUR");
    expect(countryCurrency("Netherlands")).toBe("EUR");
    expect(countryCurrency("United Kingdom")).toBe("GBP");
    expect(countryCurrency("United States")).toBe("USD");
    expect(countryCurrency("Atlantis")).toBeNull();
  });

  it("finds pricing links on the same site, the country's own first", async () => {
    const { pricingLinks } = await import("@/backend/agent/market");
    const page =
      "[Pricing](https://www.sally.io/pricing) [Preise](https://www.sally.io/de/preise) [Blog: prices](https://www.sally.io/blog/prices) [Other](https://x.test/pricing)";
    expect(pricingLinks(page, "https://www.sally.io/de/", "Germany")).toEqual(["https://www.sally.io/de/preise", "https://www.sally.io/pricing"]);
    expect(pricingLinks("no links", "https://www.sally.io/", "Germany")).toEqual([]);
  });
});

describe("matchQuote", () => {
  const memoro = "# Einfach sprechen. Memoro schreibt das Protokoll.\n\nKonzentrieren Sie sich aufs Gespräch. Fertige Protokolle in Minuten statt Stunden.";

  it("keeps a quote found as written", () => {
    expect(matchQuote("Memoro schreibt das Protokoll.", memoro)).toBe("Memoro schreibt das Protokoll.");
  });

  it("accepts sentences that are on the page in order but apart, and marks the gap with …", () => {
    expect(matchQuote("Memoro schreibt das Protokoll. Fertige Protokolle in Minuten…", memoro)).toBe(
      "Memoro schreibt das Protokoll. … Fertige Protokolle in Minuten",
    );
  });

  it("keeps only the opening part that is on the page, marked with …", () => {
    expect(matchQuote("Memoro schreibt das Protokoll. Kostenlos für immer.", memoro)).toBe("Memoro schreibt das Protokoll. …");
    expect(matchQuote("Fertige Protokolle in Minuten. Memoro schreibt das Protokoll.", memoro)).toBe("Fertige Protokolle in Minuten. …");
  });

  it("refuses a quote whose opening is not on the page, or is too short to mean anything", () => {
    expect(matchQuote("Kostenlos für immer. Memoro schreibt das Protokoll.", memoro)).toBeNull();
    expect(matchQuote("Einfach sprechen. Kostenlos für immer.", memoro)).toBeNull(); // "Einfach sprechen." is under 25 characters
  });

  it("keeps the opening of a quote that runs on into words not on the page", () => {
    const tldv = "- **Made in Germany**\nBuilt and run by a team based in Germany, with privacy designed into the product from day one.";
    expect(matchQuote("Made in Germany Built and run by a team based in Germany, with servers in Frankfurt and support in German.", tldv)).toBe(
      "Made in Germany Built and run by a team based in Germany …",
    );
  });
});

describe("legalNoticeUrl", () => {
  it("finds the Impressum or imprint link on the same site", async () => {
    const { legalNoticeUrl } = await import("@/backend/agent/market");
    const text = "[Pricing](https://jamio.test/pricing) [Impressum](https://jamio.test/impressum) [Partner imprint](https://other.test/imprint)";
    expect(legalNoticeUrl(text, "https://jamio.test/")).toBe("https://jamio.test/impressum");
    expect(legalNoticeUrl("[Legal notice](https://www.jamio.test/en/legal-notice)", "https://jamio.test/")).toBe("https://www.jamio.test/en/legal-notice");
    expect(legalNoticeUrl("[Imprint](https://other.test/imprint)", "https://jamio.test/")).toBeNull();
    expect(legalNoticeUrl("No links here.", "https://jamio.test/")).toBeNull();
  });
});

describe("namesCountry", () => {
  it.each([
    ["Made in Germany. Built by a team based in Germany.", true],
    ["Für Teams in ganz Deutschland", true],
    ["20095 Hamburg, Deutschland", true],
    ["Trusted by 50,000+ teams across 100+ countries", false],
    ["Werden Sie Teil der wachsenden Zahl führender Unternehmen", false],
  ])("%s → %s", async (quote, expected) => {
    const { namesCountry } = await import("@/backend/agent/market");
    expect(namesCountry(quote, "Germany")).toBe(expected);
  });
});

describe("priceBelongsTo (pages found by searching the company's site)", () => {
  // A tl;dv blog post that compares other companies' prices.
  const blog =
    "## Pricing compared\nTactiq Pro is the cheapest tier on this list, sitting at $8 a month.\n" +
    "Otter Pro costs $8.33 a month and remains the go-to for live transcription.\n" +
    "tl;dv Pro wins on sheer feature density: at $18 a month it hands you video recording.";

  it.each([
    ["tl;dv Pro", "tl;dv Pro wins on sheer feature density: at $18 a month", true],
    ["Otter Pro", "Otter Pro costs $8.33 a month", false],
    ["Tactiq Pro", "Tactiq Pro is the cheapest tier on this list, sitting at $8 a month.", false],
  ])("plan %s → %s", async (plan, quote, expected) => {
    const { priceBelongsTo } = await import("@/backend/agent/market");
    expect(priceBelongsTo("tl;dv", plan, quote, blog)).toBe(expected);
  });

  it("accepts an FAQ price when the company is named just before it", async () => {
    const { priceBelongsTo } = await import("@/backend/agent/market");
    expect(priceBelongsTo("Protokolla", "Per user", "Ab 4,99 € pro Nutzer und Monat", "Was kostet Protokolla?\nAb 4,99 € pro Nutzer und Monat.")).toBe(true);
    expect(priceBelongsTo("Protokolla", "Per user", "Ab 4,99 € pro Nutzer und Monat", "Was kostet ein Meeting-Tool?\nAb 4,99 € pro Nutzer und Monat.")).toBe(false);
  });
});

describe("mainSite", () => {
  it.each([
    ["https://help.otter.ai/hc/en-us", "https://otter.ai/"],
    ["https://www.tucan.ai/de/", "https://www.tucan.ai/"],
    ["https://marleyspoon.de/menu?x=1", "https://marleyspoon.de/"],
    ["https://blog.example.co.uk/post", "https://example.co.uk/"],
  ])("%s → %s", async (url, expected) => {
    const { mainSite } = await import("@/backend/agent/market");
    expect(mainSite(url)).toBe(expected);
  });
});

describe("RunBudget counts what was done, not failed attempts", () => {
  it("does not count a page read that failed on every service", async () => {
    const db = await openDatabase(":memory:");
    const recorder = new UsageRecorder(db);
    const budget = new RunBudget(db, "r2");
    const step = { runId: "r2", step: "page_reading", kind: "page_read" as const };
    await recorder.save({ ...step, provider: "firecrawl" }, {}, 100, new Error("HTTP 404"));
    await recorder.save({ ...step, provider: "plain_reader" }, {}, 100, new Error("HTTP 404"));
    await recorder.save({ ...step, provider: "firecrawl" }, { credits: 1, costSource: "unknown" }, 100);
    expect((await budget.spend()).pageReads).toBe(1);
  });
});

describe("the country's pricing page", () => {
  it("is looked for under the country version's home, in the country's language", async () => {
    const { countryHomeOf, guessedPricingPages } = await import("@/backend/agent/market");
    expect(countryHomeOf("https://www.sally.io/", "Germany")).toBe("https://www.sally.io/de/");
    expect(countryHomeOf("https://www.tucan.ai/de/kontakt", "Germany")).toBe("https://www.tucan.ai/de/");
    expect(countryHomeOf("https://protokolla.de/team", "Germany")).toBe("https://protokolla.de/");
    expect(guessedPricingPages("https://www.sally.io/de/", "Germany")).toEqual(["https://www.sally.io/de/preise", "https://www.sally.io/de/pricing"]);
    expect(guessedPricingPages("https://trengo.com/nl", "Netherlands")).toEqual(["https://trengo.com/nl/prijzen", "https://trengo.com/nl/pricing"]);
  });
});

describe("quotes with broken characters from the model", () => {
  it("get the page's own character back, and are refused when the rest is not on the page", async () => {
    const { matchQuote } = await import("@/backend/agent/evidence");
    const page = "Starter\n8€/Monat nach der 30-tägigen Testphase; jährliche Abrechnung (exkl. MwSt.)";
    const broken = "8\u001328/Monat nach der 30-t\u0000e4gigen Testphase";
    expect(matchQuote(broken, page)).toBe("8€/Monat nach der 30-tägigen Testphase");
    expect(matchQuote("9\u001328/Monat nach der 30-t\u0000e4gigen Testphase", page)).toBeNull(); // 9 is not on the page
  });

  it("do not let the escape's digits count as an amount", async () => {
    const { amountInQuote } = await import("@/backend/agent/evidence");
    expect(amountInQuote(8, "8\u001328/Monat")).toBe(true);
    expect(amountInQuote(28, "8\u001328/Monat")).toBe(false);
  });
});

describe("a broken escape that stands for two characters", () => {
  it("gets both of the page's characters back (8€/Monat)", async () => {
    const { matchQuote } = await import("@/backend/agent/evidence");
    const page = "Starter\n8€/Monat nach der 30-tägigen Testphase; jährliche Abrechnung (exkl. MwSt.)";
    expect(matchQuote("8\u001324Monat nach der 30-t\u0000e4gigen Testphase", page)).toBe("8€/Monat nach der 30-tägigen Testphase");
    expect(matchQuote("9\u001324Monat nach der 30-t\u0000e4gigen Testphase", page)).toBeNull();
  });
});

describe("prices on the company's own posts about other products", () => {
  // A tl;dv blog post reviewing Sally: Sally's prices, on tl;dv's site.
  const review =
    "tl;dv vs Sally: which notetaker?\nSally AI Pricing: How Much Does It Cost in 2026?\n\n" +
    "Sally runs three paid tiers, priced per seat. Here are the annual prices:\n\n1. Starter: €8/mo\n2. Pro: €34/mo";

  it("drops a price when another company in the run is named closer to it", async () => {
    const { priceBelongsTo } = await import("@/backend/agent/market");
    expect(priceBelongsTo("tl;dv", "Starter", "Starter: €8/mo", review, ["Sally AI", "Jamie"])).toBe(false);
    expect(priceBelongsTo("tl;dv", "Starter", "Sally runs three paid tiers, priced per seat.", review, ["Sally AI"])).toBe(false);
  });

  it("keeps a price whose quote names the company itself", async () => {
    const { priceBelongsTo } = await import("@/backend/agent/market");
    const page = "Pricing compared\ntl;dv Pro wins on sheer feature density: at $18 a month, more than Sally.";
    expect(priceBelongsTo("tl;dv", "tl;dv Pro", "tl;dv Pro wins on sheer feature density: at $18 a month", page, ["Sally AI"])).toBe(true);
  });

  it.each([
    ["https://tldv.io/blog/sally-ai-review", true],
    ["https://www.meetjamie.ai/blog/pocket-alternatives", true],
    ["https://www.sally.io/de/blog/zoom-companion-alternativen", true],
    ["https://fireflies.ai/blog/krisp-vs-fireflies", true],
    ["https://tldv.io/blog/leexi-notes", true], // names another company in the run
    ["https://www.meetjamie.ai/pricing", false],
    ["https://tldv.io/de/faq/was-kostet-tldv", false],
  ])("%s is about other products: %s", async (url, expected) => {
    const { aboutOtherProducts } = await import("@/backend/agent/market");
    expect(aboutOtherProducts(url, url.includes("tldv") ? "tl;dv" : url.includes("jamie") ? "Jamie" : "Fireflies.ai", ["Sally AI", "Leexi", "Jamie", "tl;dv"])).toBe(expected);
  });

  it("finds the main pricing page without the country section", async () => {
    const { mainPricingPage } = await import("@/backend/agent/market");
    expect(mainPricingPage("https://www.meetjamie.ai/de/")).toBe("https://www.meetjamie.ai/pricing");
    expect(mainPricingPage("not a url")).toBeNull();
  });
});

describe("a price quote that puts the plan's heading in front of its price", () => {
  // meetjamie.ai/pricing: a line of text between the plan's heading and its price.
  const page =
    "* ### Team\n\n  A secure, collaborative workspace for startups and growing teams.\n\n  €33/seat/mo.\n\n  billed annually\n\n  Everything in Pro, plus:\n";

  it("keeps the page's own words after the heading when the plan is named just before them", async () => {
    const { quoteAfterPlanHeading } = await import("@/backend/agent/market");
    expect(quoteAfterPlanHeading("Team", "Team\n\n€33/seat/mo.\n\n  billed annually", page)).toBe("€33/seat/mo.\n\n  billed annually");
  });

  it("refuses when the first line is not the plan, or the plan is not named before the price", async () => {
    const { quoteAfterPlanHeading } = await import("@/backend/agent/market");
    expect(quoteAfterPlanHeading("Pro", "Team\n\n€33/seat/mo.", page)).toBeNull();
    expect(quoteAfterPlanHeading("Business", "Business\n\n€33/seat/mo.", page)).toBeNull();
    expect(quoteAfterPlanHeading("Team", "Team\n\n€35/seat/mo.", page)).toBeNull(); // not on the page
    expect(quoteAfterPlanHeading("Team", "€33/seat/mo.", page)).toBeNull(); // no heading line
  });
});

describe("searching other filings for a company", () => {
  it("takes the company's distinctive first word", async () => {
    const { searchName } = await import("@/backend/agent/deep-dive");
    expect(searchName("SOUNDHOUND AI, INC.")).toBe("SOUNDHOUND");
    expect(searchName("Cerence Inc.")).toBe("Cerence");
    expect(searchName("The Trade Desk, Inc.")).toBeNull();
    expect(searchName("IBM")).toBeNull();
  });

  it("finds the sentence that names it, as a whole word", async () => {
    const { sentenceNaming } = await import("@/backend/agent/deep-dive");
    const section = "The market is competitive.\nVoice specialists. Companies such as SoundHound offer voice assistants; others build their own.";
    expect(sentenceNaming(section, "SOUNDHOUND")).toBe("Companies such as SoundHound offer voice assistants;");
    expect(sentenceNaming("We compete with SoundHoundish tools.", "SoundHound")).toBeNull();
  });
});

describe("a description in place of a company's name", () => {
  it.each([
    ["a major Japanese automaker", true],
    ["A multinational OEM", true],
    ["an EV maker", true],
    ["the largest US bank", true],
    ["The Home Depot", false],
    ["Stellantis", false],
    ["A123 Systems", false],
  ])("%s is unnamed: %s", async (company, expected) => {
    const { unnamed } = await import("@/backend/agent/deep-dive");
    expect(unnamed(company)).toBe(expected);
  });
});
