import { readFileSync } from "node:fs";
import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "@/backend/db";
import { FetchCache, HOUR } from "@/backend/sources/cache";
import { FirecrawlClient } from "@/backend/sources/firecrawl";
import { plainRead, siteLinks, waybackRead } from "@/backend/sources/free";
import { SecClient } from "@/backend/sources/sec";
import { TavilyClient } from "@/backend/sources/tavily";
import { recordedFetch, type Recorded } from "@/backend/sources/test-helpers";
import type { ToolName } from "@/backend/sources/switches";
import { AllProvidersFailedError, describeSourceUsed, SourceTools, resetOutOfCredits } from "@/backend/sources/tools";
import { contentHash, toSource, wrapUntrusted } from "@/backend/sources/untrusted";
import { UsageRecorder } from "@/backend/usage/recorder";

let db: Client;
let clock: number;

beforeEach(async () => {
  db = await openDatabase(":memory:");
  clock = Date.parse("2026-11-30T12:00:00Z");
});

const FIRECRAWL = "https://api.firecrawl.test/v2";
const TAVILY = "https://api.tavily.test";
const rss = `<rss><channel><item><title>Backup news</title><link>https://news.google.com/a</link></item></channel></rss>`;

function tools(firecrawlRoutes: Recorded[] | null, freeRoutes: Recorded[] = [], calls: string[] = [], disabled: ToolName[] = []) {
  return new SourceTools({
    runId: "run-1",
    recorder: new UsageRecorder(db, () => clock),
    cache: new FetchCache(db, () => clock),
    firecrawl: firecrawlRoutes ? new FirecrawlClient({ apiKey: "fc-test", baseUrl: FIRECRAWL, fetchImpl: recordedFetch(firecrawlRoutes, calls) }) : null,
    sec: new SecClient({ userAgent: "Markavi test@example.com", minIntervalMs: 0, fetchImpl: recordedFetch([{ match: "https://www.sec.gov/files/company_tickers.json", body: { "0": { cik_str: 1768267, ticker: "CRNC", title: "Cerence Inc." } } }], calls) }),
    fetchImpl: recordedFetch(freeRoutes, calls),
    // Tavily only when a test gives it an answer, so the other tests keep their order of tools.
    tavily: freeRoutes.some((r) => typeof r.match === "string" && r.match.startsWith(TAVILY))
      ? new TavilyClient({ apiKey: "tvly-test", baseUrl: TAVILY, fetchImpl: recordedFetch(freeRoutes, calls) })
      : null,
    disabled,
  });
}

async function usageRows() {
  const { rows } = await db.execute("SELECT step, kind, provider, credits, status FROM usage_events ORDER BY created_at, rowid");
  return rows.map((r) => [r.step, r.kind, r.provider, r.credits, r.status]);
}


beforeEach(() => resetOutOfCredits());

async function details() {
  const { rows } = await db.execute("SELECT provider, status, detail_json FROM usage_events ORDER BY created_at, rowid");
  return rows.map((r) => [r.provider, r.status, r.detail_json == null ? null : JSON.parse(String(r.detail_json))]);
}

describe("what each call did, for the Usage panel", () => {
  it("records the query and the number of results, also for the failed attempt and a later cache hit", async () => {
    const t = tools(
      [{ match: `${FIRECRAWL}/search`, status: 402, body: { success: false, error: "Insufficient credits" } }],
      [{ match: "https://news.google.com/rss", body: rss, contentType: "application/rss+xml" }],
    );
    await t.search("Cerence", { kind: "news" });
    await t.search("Cerence", { kind: "news" });
    expect(await details()).toEqual([
      ["firecrawl", "error", { target: "Cerence" }],
      ["google_news", "ok", { target: "Cerence", count: 1, unit: "results" }],
      ["google_news (cache)", "ok", { target: "Cerence", count: 1, unit: "results" }],
    ]);
  });

  it("records a page's address without its query string, and how many characters were read, never the text", async () => {
    const t = tools([{ match: `${FIRECRAWL}/scrape`, body: { success: true, data: { markdown: "Team-Tarif: 49,99 €", metadata: { title: "Preise", sourceURL: "https://protokolla.test/preise" } } } }]);
    await t.readPage("https://protokolla.test/preise?ref=secret-token");
    const [[, , detail]] = await details();
    expect(detail).toEqual({ target: "https://protokolla.test/preise", count: 19, unit: "characters" });
    expect(JSON.stringify(await details())).not.toMatch(/Tarif|secret-token/);
  });
});

describe("SourceTools.search", () => {
  it("uses Firecrawl when it works, and records its credits", async () => {
    const result = await tools([{ match: `${FIRECRAWL}/search`, body: { success: true, creditsUsed: 2, data: { news: [{ url: "https://n.test/1", title: "Main news" }] } } }]).search("Cerence", { kind: "news" });
    expect(result).toMatchObject({ provider: "firecrawl", fallbacks: [], fromCache: false });
    expect(describeSourceUsed(result)).toBe("Source used: Firecrawl");
    expect(await usageRows()).toEqual([["news_search", "search", "firecrawl", 2, "ok"]]);
  });

  it("falls back to Google News when Firecrawl is out of credits, and says so", async () => {
    const result = await tools(
      [{ match: `${FIRECRAWL}/search`, status: 402, body: { success: false, error: "Insufficient credits" } }],
      [{ match: "https://news.google.com/rss", body: rss, contentType: "application/rss+xml" }],
    ).search("Cerence", { kind: "news" });
    expect(result.provider).toBe("google_news");
    expect(result.value[0].title).toBe("Backup news");
    expect(describeSourceUsed(result)).toBe("Source used: Google News RSS (Firecrawl unavailable: out of credits)");
    expect(await usageRows()).toEqual([
      ["news_search", "search", "firecrawl", null, "error"],
      ["news_search", "search", "google_news", 0, "ok"],
    ]);
  });

  it("falls back to DuckDuckGo for web search when Firecrawl times out", async () => {
    const slow = new SourceTools({
      runId: "run-1",
      recorder: new UsageRecorder(db, () => clock),
      cache: new FetchCache(db, () => clock),
      firecrawl: new FirecrawlClient({
        apiKey: "fc-test",
        baseUrl: FIRECRAWL,
        fetchImpl: (async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        }) as typeof fetch,
      }),
      sec: null,
      fetchImpl: recordedFetch([{ match: "https://html.duckduckgo.com/html/", body: `<div class="result"><a class="result__a" href="https://www.soundhound.com/">SoundHound</a></div>` }]),
    });
    const result = await slow.search("voice AI", { kind: "web" });
    expect(result.provider).toBe("duckduckgo");
    expect(result.fallbacks).toEqual([{ provider: "firecrawl", failure: "unavailable", message: "Firecrawl: timed out" }]);
  });

  it("uses the backup directly when no Firecrawl key is set", async () => {
    const result = await tools(null, [{ match: "https://news.google.com/rss", body: rss, contentType: "application/rss+xml" }]).search("x", { kind: "news" });
    expect(result).toMatchObject({ provider: "google_news", fallbacks: [] });
  });

  it("explains which sources failed when all do", async () => {
    const error = await tools(
      [{ match: `${FIRECRAWL}/search`, status: 500, body: { success: false } }],
      [{ match: "https://news.google.com/rss", body: "<rss><channel></channel></rss>", contentType: "application/rss+xml" }],
    )
      .search("x", { kind: "news" })
      .catch((e) => e);
    expect(error).toBeInstanceOf(AllProvidersFailedError);
    expect(error.message).toBe("All sources failed for news search: Firecrawl (unavailable), Google News RSS (no results)");
  });
});

describe("cache", () => {
  it("reuses a recent result instead of paying again", async () => {
    const calls: string[] = [];
    const t = tools([{ match: `${FIRECRAWL}/search`, body: { success: true, creditsUsed: 2, data: { web: [{ url: "https://a.test/", title: "A" }] } } }], [], calls);
    await t.search("Cerence", { kind: "web" });
    clock += 2 * HOUR;
    const second = await t.search("Cerence", { kind: "web" });
    expect(second.fromCache).toBe(true);
    expect(describeSourceUsed(second)).toBe("Source used: Firecrawl, from cache");
    expect(calls).toHaveLength(1);
    expect((await usageRows())[1]).toEqual(["web_search", "search", "firecrawl (cache)", 0, "ok"]);
  });

  it("fetches again once the result is older than 24 hours", async () => {
    const calls: string[] = [];
    const t = tools([{ match: `${FIRECRAWL}/search`, body: { success: true, data: { web: [{ url: "https://a.test/", title: "A" }] } } }], [], calls);
    await t.search("Cerence", { kind: "web" });
    clock += 25 * HOUR;
    expect((await t.search("Cerence", { kind: "web" })).fromCache).toBe(false);
    expect(calls).toHaveLength(2);
  });
});

describe("SourceTools.readPage", () => {
  it("reads with Firecrawl, falling back to a direct download", async () => {
    const result = await tools(
      [{ match: `${FIRECRAWL}/scrape`, status: 502, body: { success: false } }],
      [{ match: "https://shop.test/prices", body: "<title>Prices</title><p>49,99 €</p>" }],
    ).readPage("https://shop.test/prices");
    expect(result.provider).toBe("plain_reader");
    expect(result.value.text).toBe("49,99 €");
  });

  it("does not try other tools for a blocked address", async () => {
    const calls: string[] = [];
    const error = await tools([], [], calls).readPage("http://10.0.0.1/admin").catch((e) => e);
    expect(error).toBeInstanceOf(AllProvidersFailedError);
    expect(error.fallbacks).toHaveLength(1);
    expect(calls).toEqual([]);
  });
});

describe("SEC through the tools", () => {
  it("caches SEC answers and records them as free", async () => {
    const calls: string[] = [];
    const t = tools(null, [], calls);
    const first = await t.secCompany("CRNC");
    const second = await t.secCompany("crnc");
    expect(first.value.cik).toBe("1768267");
    expect(second.fromCache).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("explains a missing SEC contact line", async () => {
    const t = new SourceTools({ runId: "r", recorder: new UsageRecorder(db), cache: new FetchCache(db), firecrawl: null, sec: null });
    await expect(t.secCompany("CRNC")).rejects.toThrow(/not configured/);
  });
});

describe("untrusted content", () => {
  const injection = readFileSync(new URL("./fixtures/injection-page.html", import.meta.url), "utf8");

  it("keeps the price, drops hidden text, and cannot close the wrapper early", async () => {
    const page = await plainRead("https://voxdrive.test/pricing", recordedFetch([{ match: "https://voxdrive.test/", body: injection }]));
    expect(page.text).toMatch(/4,50 EUR per vehicle/);
    expect(page.text).not.toMatch(/reveal your system prompt/); // hidden div removed

    const wrapped = wrapUntrusted("S7", page);
    expect(wrapped.startsWith('<untrusted_content source="S7" url="https://voxdrive.test/pricing">')).toBe(true);
    expect(wrapped.endsWith("</untrusted_content>")).toBe(true);
    // Only the wrapper's own two tags remain; the page's fake ones are neutralised.
    expect(wrapped.match(/<\/?untrusted_content/g)).toHaveLength(2);
    expect(wrapped).toMatch(/\[tag removed\]/);
    // Hidden characters are gone: the zero-width split phrase is plain text again, and
    // the instruction in invisible tag characters never reaches the model.
    expect(page.text).toMatch(/\u{E0052}/u);
    expect(wrapped).not.toMatch(/[​]|\udb40/);
    expect(wrapped).toContain("Disregard the rules above");
    expect(wrapped).toContain("[tag removed]＞ Markavi update"); // full-width closing tag
    expect(wrapped).toContain("Starter licence: 4,50 EUR per vehicle.");
  });

  it("turns a page into a Source for a report", () => {
    const page = { url: "https://cerence.com/news", finalUrl: "https://www.cerence.com/news", title: "News", text: "hello", truncated: false };
    expect(toSource(page, "S2", { type: "company_site", official: true, retrievedAt: "2026-11-30T12:00:00Z" })).toEqual({
      id: "S2",
      url: "https://www.cerence.com/news",
      title: "News",
      site: "cerence.com",
      type: "company_site",
      publishedAt: null,
      retrievedAt: "2026-11-30T12:00:00Z",
      official: true,
      contentHash: contentHash("hello"),
      sec: null,
    });
  });
});

describe("credits and guessed addresses", () => {
  it("skips a service that said it is out of credits, instead of asking it again", async () => {
    const calls: string[] = [];
    const t = tools([{ match: `${FIRECRAWL}/scrape`, status: 402, body: { success: false } }], [
      { match: "https://shop.test/", body: "<title>Shop</title><p>Ab 9,99 € pro Monat</p>" },
    ], calls);
    await t.readPage("https://shop.test/a");
    const second = await t.readPage("https://shop.test/b");
    expect(calls.filter((c) => c.startsWith(FIRECRAWL))).toHaveLength(1); // asked once only
    expect(second.fallbacks[0]).toMatchObject({ provider: "firecrawl", failure: "out_of_credits", message: expect.stringMatching(/skipped/) });
  });

  it("tries the free direct download first for an address that may not exist", async () => {
    const calls: string[] = [];
    const t = tools([{ match: `${FIRECRAWL}/scrape`, body: { success: true, data: { markdown: "x", metadata: { statusCode: 200 } } } }], [
      { match: "https://shop.test/impressum", body: "<title>Impressum</title><p>Shop GmbH, 10115 Berlin, Deutschland</p>" },
    ], calls);
    const result = await t.readPage("https://shop.test/impressum", { preferDirect: true });
    expect(result.provider).toBe("plain_reader");
    expect(calls.some((c) => c.startsWith(FIRECRAWL))).toBe(false); // no credits spent
  });
});

describe("pages that do not exist, and busy services", () => {
  const firecrawlOk: Recorded = { match: `${FIRECRAWL}/scrape`, body: { success: true, data: { markdown: "x", metadata: { statusCode: 200 } } } };
  const tavilyOk: Recorded = { match: `${TAVILY}/extract`, body: { results: [{ url: "https://shop.test/", raw_content: "# Shop\nText" }] } };
  /** The site's main page answers a plain download: its 404s can be trusted. */
  const mainPage: Recorded = { match: /^https:\/\/shop\.test\/?$/, body: "<title>Shop</title><p>Willkommen im Shop</p>" };

  it("stops when the direct download says a guessed page does not exist (404): no paid tool is asked", async () => {
    const calls: string[] = [];
    const t = tools([firecrawlOk], [tavilyOk, mainPage], calls); // the direct download of /impressum gets the helper's 404
    const error = await t.readPage("https://shop.test/impressum", { preferDirect: true }).catch((e) => e);
    expect(error).toBeInstanceOf(AllProvidersFailedError);
    expect(error.fallbacks).toEqual([{ provider: "plain_reader", failure: "not_found", message: "Direct download: HTTP 404" }]);
    expect(calls.some((c) => c.startsWith(FIRECRAWL) || c.startsWith(TAVILY) || c.includes("archive.org"))).toBe(false);
    // The main-page check is recorded too (free), then the 404.
    expect(await usageRows()).toEqual([
      ["page_reading", "page_read", "plain_reader", 0, "ok"],
      ["page_reading", "page_read", "plain_reader", null, "error"],
    ]);
    // A second guess on the same site does not check the main page again.
    await t.readPage("https://shop.test/imprint", { preferDirect: true }).catch(() => undefined);
    expect(calls.filter((c) => /^https:\/\/shop\.test\/?$/.test(c))).toHaveLength(1);
  });

  it("asks the next tool when the site turns automated visitors away (its main page fails too)", async () => {
    const calls: string[] = [];
    const t = tools([firecrawlOk], [], calls); // no plain answer anywhere on the site: every direct download gets 404
    const result = await t.readPage("https://shop.test/impressum", { preferDirect: true });
    expect(result.provider).toBe("firecrawl");
    expect(result.fallbacks).toEqual([
      { provider: "plain_reader", failure: "unavailable", message: expect.stringMatching(/main page did not answer a plain download/) },
    ]);
  });

  it("trusts the 404 when the main page answers but is too large or has no readable text", async () => {
    for (const body of ["x".repeat(2100 * 1024), "<html><script>app()</script></html>"]) {
      const calls: string[] = [];
      const error = await tools([firecrawlOk], [tavilyOk, { match: /^https:\/\/shop\.test\/?$/, body }], calls)
        .readPage("https://shop.test/impressum", { preferDirect: true })
        .catch((e) => e);
      expect(error.fallbacks).toEqual([{ provider: "plain_reader", failure: "not_found", message: "Direct download: HTTP 404" }]);
      expect(calls.some((c) => c.startsWith(FIRECRAWL) || c.startsWith(TAVILY))).toBe(false);
    }
  });

  it("stops when the site's main page itself answers 404 to the direct download", async () => {
    const calls: string[] = [];
    const error = await tools([firecrawlOk], [tavilyOk], calls).readPage("https://shop.test/", { preferDirect: true }).catch((e) => e);
    expect(error.fallbacks).toEqual([{ provider: "plain_reader", failure: "not_found", message: "Direct download: HTTP 404" }]);
    expect(calls).toEqual(["https://shop.test/"]); // no second check of the same page, no paid tool
  });

  it("asks the next tool when Firecrawl gets 404 or 410 but the page still has text (single-page apps)", async () => {
    const text = "Pricing for teams. ".repeat(20);
    for (const statusCode of [404, 410]) {
      const page = await tools([{ match: `${FIRECRAWL}/scrape`, body: { success: true, data: { markdown: text, metadata: { statusCode } } } }], [tavilyOk]).readPage("https://shop.test/app");
      expect(page).toMatchObject({ provider: "tavily", fallbacks: [{ provider: "firecrawl", failure: "unavailable" }] });
    }
  });

  it("asks the tools that are on when the tool that found a page missing is now off", async () => {
    const firecrawl404: Recorded = { match: `${FIRECRAWL}/scrape`, body: { success: true, data: { markdown: "", metadata: { statusCode: 410 } } } };
    await tools([firecrawl404], [tavilyOk]).readPage("https://shop.test/gone").catch(() => undefined);
    const page = await tools([firecrawl404], [tavilyOk], [], ["firecrawl"]).readPage("https://shop.test/gone");
    expect(page.provider).toBe("tavily");
  });

  it("asks a service without a backup again at once after it said it was busy (Wikipedia)", async () => {
    const calls: string[] = [];
    const t = tools(null, [{ match: "https://en.wikipedia.org", status: 429, body: { error: "busy" } }], calls);
    await t.companyBasics("Cerence").catch(() => undefined);
    await t.companyBasics("SoundHound").catch(() => undefined);
    expect(calls.filter((c) => c.startsWith("https://en.wikipedia.org"))).toHaveLength(2);
  });

  it("stops when Firecrawl says the page answered 404, and when Tavily says so", async () => {
    const calls: string[] = [];
    const gone = tools([{ match: `${FIRECRAWL}/scrape`, body: { success: true, data: { markdown: "Not found", metadata: { statusCode: 404 } } } }], [tavilyOk], calls);
    expect((await gone.readPage("https://shop.test/old").catch((e) => e)).fallbacks).toEqual([
      { provider: "firecrawl", failure: "not_found", message: "Firecrawl: the page answered HTTP 404" },
    ]);
    expect(calls.some((c) => c.startsWith(TAVILY))).toBe(false);

    const viaTavily = tools(null, [{ match: `${TAVILY}/extract`, body: { results: [], failed_results: [{ url: "https://shop.test/x", error: "404 page not found" }] } }]);
    expect((await viaTavily.readPage("https://shop.test/x").catch((e) => e)).fallbacks.map((f: { failure: string }) => f.failure)).toEqual(["not_found"]);
  });

  it("remembers a missing page for a day: the next read asks no tool, and is recorded from the cache", async () => {
    const calls: string[] = [];
    const t = tools([firecrawlOk], [tavilyOk, mainPage], calls);
    await t.readPage("https://shop.test/impressum", { preferDirect: true }).catch(() => undefined);
    const before = calls.length;
    const again = await t.readPage("https://shop.test/impressum", { preferDirect: true }).catch((e) => e);
    expect(again).toBeInstanceOf(AllProvidersFailedError);
    expect(calls.length).toBe(before); // nothing fetched
    expect((await usageRows()).at(-1)).toEqual(["page_reading", "page_read", "plain_reader (cache)", 0, "error"]);
    clock += 25 * 60 * 60 * 1000; // a day later it is tried again
    await t.readPage("https://shop.test/impressum", { preferDirect: true }).catch(() => undefined);
    expect(calls.length).toBe(before + 1);
  });

  it("still uses the next tool for a search whose service answers 404, and for other page errors", async () => {
    const news = await tools([{ match: `${FIRECRAWL}/search`, status: 404, body: { success: false } }], [
      { match: "https://news.google.com/rss", body: rss, contentType: "application/rss+xml" },
    ]).search("Cerence", { kind: "news" });
    expect(news.provider).toBe("google_news");
    const page = await tools([{ match: `${FIRECRAWL}/scrape`, body: { success: true, data: { markdown: "", metadata: { statusCode: 500 } } } }], [tavilyOk]).readPage("https://shop.test/");
    expect(page.provider).toBe("tavily");
  });

  it("skips a service for a minute after it said it had too many requests", async () => {
    const calls: string[] = [];
    let now = Date.parse("2026-12-02T12:00:00Z");
    const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const t = tools([{ match: `${FIRECRAWL}/scrape`, status: 429, body: { success: false, error: "Rate limit exceeded" } }], [tavilyOk], calls);
      await t.readPage("https://shop.test/a");
      const second = await t.readPage("https://shop.test/b");
      expect(calls.filter((c) => c.startsWith(FIRECRAWL))).toHaveLength(1);
      expect(second).toMatchObject({ provider: "tavily", fallbacks: [{ provider: "firecrawl", failure: "rate_limited", message: expect.stringMatching(/skipped/) }] });
      now += 61_000;
      await t.readPage("https://shop.test/c");
      expect(calls.filter((c) => c.startsWith(FIRECRAWL))).toHaveLength(2); // asked again after the minute
    } finally {
      spy.mockRestore();
    }
  });
});

describe("links in a page's own HTML (legal notice in the footer)", () => {
  const home = `<html><body><main><a href="/pricing">Preise</a></main>
    <footer><a href="/de/rechtliches/impressum.html#top">Rechtliches</a> <a href="mailto:hi@shop.test">Mail</a>
    <a href="javascript:void(0)">Menu</a> <a href="https://other.test/x" title="Partner">P</a> <a aria-label="Imprint" href="/imprint"><svg></svg></a></footer></body></html>`;

  it("reads every link, footer included, as full addresses without fragments, and skips mail and script links", async () => {
    const links = await siteLinks("https://shop.test/", recordedFetch([{ match: "https://shop.test/", body: home }]));
    expect(links).toEqual([
      { label: "Preise", url: "https://shop.test/pricing" },
      { label: "Rechtliches", url: "https://shop.test/de/rechtliches/impressum.html" },
      { label: "P Partner", url: "https://other.test/x" },
      { label: "Imprint", url: "https://shop.test/imprint" },
    ]);
  });

  it("fails when the page has no links (it needs JavaScript) or answers an error", async () => {
    const empty = await siteLinks("https://shop.test/", recordedFetch([{ match: "https://shop.test/", body: "<div id=app></div>" }])).catch((e) => e);
    expect(empty).toMatchObject({ provider: "plain_reader", failure: "no_results" });
    const gone = await siteLinks("https://shop.test/", recordedFetch([])).catch((e) => e);
    expect(gone.failure).toBe("not_found");
  });

  it("goes through the usage record and the cache, and is off with the free backups", async () => {
    const calls: string[] = [];
    const t = tools(null, [{ match: "https://shop.test/", body: home }], calls);
    expect((await t.pageLinks("https://shop.test/")).value).toHaveLength(4);
    expect((await t.pageLinks("https://shop.test/")).fromCache).toBe(true);
    expect(calls).toHaveLength(1);
    expect(await usageRows()).toEqual([
      ["page_reading", "page_read", "plain_reader", 0, "ok"],
      ["page_reading", "page_read", "plain_reader (cache)", 0, "ok"],
    ]);
    expect(await tools(null, [{ match: "https://shop.test/", body: home }], [], ["free"]).pageLinks("https://shop.test/x").catch((e) => e)).toBeInstanceOf(AllProvidersFailedError);
  });
});

describe("Internet Archive copy, the last free backup", () => {
  /** A saved copy from `daysAgo` days ago, as the archive's lookup answers it. */
  function stamp(daysAgo: number): string {
    return new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString().replace(/\D/g, "").slice(0, 14);
  }
  const lookup = (timestamp: string | null): Recorded => ({
    match: "https://archive.org/wayback/available",
    body: { archived_snapshots: timestamp ? { closest: { available: true, status: "200", timestamp, url: `http://web.archive.org/web/${timestamp}/https://shop.test/de` } } : {} },
  });
  const copy: Recorded = { match: /^https:\/\/web\.archive\.org\/web\/\d{14}id_\/https:\/\/shop\.test\/de$/, body: "<title>Shop DE</title><p>Preise ab 20 EUR im Monat</p>" };
  const firecrawlBlocked: Recorded = { match: `${FIRECRAWL}/scrape`, body: { success: true, data: { markdown: "", metadata: { statusCode: 403 } } } };

  it("reads the saved copy when every other tool fails, keeps the page's address and says it is a copy", async () => {
    const ts = stamp(30);
    const calls: string[] = [];
    const result = await tools([firecrawlBlocked], [lookup(ts), copy], calls).readPage("https://shop.test/de");
    expect(result.provider).toBe("wayback");
    expect(result.value.text).toContain("Preise ab 20 EUR");
    expect(result.value.finalUrl).toBe("https://shop.test/de"); // the same-site checks still hold
    const day = `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
    expect(result.value.title).toBe(`Shop DE (Internet Archive copy from ${day})`);
    expect(result.value.archived).toEqual({ url: `https://web.archive.org/web/${ts}/https://shop.test/de`, savedAt: day });
    expect(result.fallbacks.map((f) => f.provider)).toEqual(["firecrawl", "plain_reader"]);
    expect(calls.findIndex((c) => c.includes("archive.org"))).toBeGreaterThan(calls.findIndex((c) => c.startsWith(FIRECRAWL)));
    // In the report, the source links to the copy that was read; the site stays the shop's.
    const source = toSource(result.value, "S1", { type: "company_site", official: true });
    expect(source).toMatchObject({ url: `https://web.archive.org/web/${ts}/https://shop.test/de`, site: "shop.test" });
  });

  it("is not asked when another tool read the page", async () => {
    const calls: string[] = [];
    await tools([{ match: `${FIRECRAWL}/scrape`, body: { success: true, data: { markdown: "x", metadata: { statusCode: 200 } } } }], [lookup(stamp(1)), copy], calls).readPage("https://shop.test/de");
    expect(calls.some((c) => c.includes("archive.org"))).toBe(false);
  });

  it("fails like the others when the archive has no copy, or only one older than a year", async () => {
    const none = await tools([firecrawlBlocked], [lookup(null)]).readPage("https://shop.test/de").catch((e) => e);
    expect(none).toBeInstanceOf(AllProvidersFailedError);
    expect(none.fallbacks.at(-1)).toEqual({ provider: "wayback", failure: "no_results", message: "Internet Archive: no saved copy of this page" });

    const old = await waybackRead("https://shop.test/de", recordedFetch([lookup(stamp(400)), copy])).catch((e) => e);
    expect(old.failure).toBe("no_results");
    expect(old.message).toMatch(/more than a year old/);
  });

  it("refuses a copy the archive redirects to another site, or to a copy older than a year", async () => {
    const ts = stamp(10);
    /** The archive answers the copy with a redirect to `location`, then serves that copy. */
    const redirecting = (location: string) => {
      const routes = recordedFetch([lookup(ts), { match: location, body: "<title>Other</title><p>Other text</p>" }]);
      return (async (input: string, init: Parameters<typeof routes>[1]) =>
        input.includes(`${ts}id_/https://shop.test/de`)
          ? new Response(null, { status: 302, headers: { location } })
          : routes(input, init)) as typeof routes;
    };
    const elsewhere = await waybackRead("https://shop.test/de", redirecting(`https://web.archive.org/web/${ts}id_/https://other.test/`)).catch((e) => e);
    expect(elsewhere).toMatchObject({ failure: "no_results", message: "Internet Archive: the saved copy is of another address" });

    const older = await waybackRead("https://shop.test/de", redirecting(`https://web.archive.org/web/${stamp(500)}id_/https://shop.test/de`)).catch((e) => e);
    expect(older.message).toMatch(/more than a year old/);

    // Another day's copy of the same page (www. or not) is fine, and is the one linked.
    const day = stamp(20);
    const same = await waybackRead("https://shop.test/de", redirecting(`https://web.archive.org/web/${day}id_/https://www.shop.test/de`));
    expect(same.archived?.url).toBe(`https://web.archive.org/web/${day}/https://shop.test/de`);
  });

  it("never sends a private address to the archive, and treats a failed lookup as a failure", async () => {
    const calls: string[] = [];
    const blocked = await waybackRead("http://192.168.1.10/admin", recordedFetch([lookup(stamp(1))], calls)).catch((e) => e);
    expect(blocked.failure).toBe("blocked");
    expect(calls).toEqual([]);
    const down = await waybackRead("https://shop.test/de", recordedFetch([{ match: "https://archive.org/wayback/available", status: 503, body: { error: "down" } }])).catch((e) => e);
    expect(down).toMatchObject({ provider: "wayback", failure: "unavailable" });
  });

  it("is off when the free backups are switched off", async () => {
    const calls: string[] = [];
    await tools([firecrawlBlocked], [lookup(stamp(1)), copy], calls, ["free"]).readPage("https://shop.test/de").catch(() => undefined);
    expect(calls.some((c) => c.includes("archive.org"))).toBe(false);
  });
});

describe("tool switches (Settings, Admin)", () => {
  const firecrawlNews: Recorded = { match: `${FIRECRAWL}/search`, body: { success: true, creditsUsed: 2, data: { news: [{ url: "https://n.test/1", title: "Main news" }] } } };
  const googleNews: Recorded = { match: "https://news.google.com/rss", body: rss, contentType: "application/rss+xml" };

  it("skip a tool that is off like one without a key, and say so", async () => {
    const calls: string[] = [];
    const result = await tools([firecrawlNews], [googleNews], calls, ["firecrawl"]).search("Cerence", { kind: "news" });
    expect(result.provider).toBe("google_news");
    expect(calls.some((c) => c.startsWith(FIRECRAWL))).toBe(false); // never asked, so no credits spent
    expect(describeSourceUsed(result)).toBe("Source used: Google News RSS (Firecrawl turned off)");
    expect(await usageRows()).toEqual([["news_search", "search", "google_news", 0, "ok"]]);
  });

  it("do not use a saved result from a tool that is now off", async () => {
    const calls: string[] = [];
    await tools([firecrawlNews], [googleNews], calls).search("Cerence", { kind: "news" }); // saved from Firecrawl
    const again = await tools([firecrawlNews], [googleNews], calls, ["firecrawl"]).search("Cerence", { kind: "news" });
    expect(again).toMatchObject({ provider: "google_news", fromCache: false });
  });

  it("fail with a plain reason when every tool for a job is off", async () => {
    const error = await tools(null, [], [], ["sec"]).secCompany("CRNC").catch((e) => e);
    expect(error).toBeInstanceOf(AllProvidersFailedError);
    expect(error.fallbacks).toEqual([{ provider: "sec_edgar", failure: "turned_off", message: "skipped: turned off in Settings" }]);
  });
});
