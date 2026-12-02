import { readFileSync } from "node:fs";
import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import { FetchCache, HOUR } from "@/lib/sources/cache";
import { FirecrawlClient } from "@/lib/sources/firecrawl";
import { plainRead } from "@/lib/sources/free";
import { SecClient } from "@/lib/sources/sec";
import { recordedFetch, type Recorded } from "@/lib/sources/test-helpers";
import type { ToolName } from "@/lib/sources/switches";
import { AllProvidersFailedError, describeSourceUsed, SourceTools, resetOutOfCredits } from "@/lib/sources/tools";
import { contentHash, toSource, wrapUntrusted } from "@/lib/sources/untrusted";
import { UsageRecorder } from "@/lib/usage/recorder";

let db: Client;
let clock: number;

beforeEach(async () => {
  db = await openDatabase(":memory:");
  clock = Date.parse("2026-11-30T12:00:00Z");
});

const FIRECRAWL = "https://api.firecrawl.test/v2";
const rss = `<rss><channel><item><title>Backup news</title><link>https://news.google.com/a</link></item></channel></rss>`;

function tools(firecrawlRoutes: Recorded[] | null, freeRoutes: Recorded[] = [], calls: string[] = [], disabled: ToolName[] = []) {
  return new SourceTools({
    runId: "run-1",
    recorder: new UsageRecorder(db, () => clock),
    cache: new FetchCache(db, () => clock),
    firecrawl: firecrawlRoutes ? new FirecrawlClient({ apiKey: "fc-test", baseUrl: FIRECRAWL, fetchImpl: recordedFetch(firecrawlRoutes, calls) }) : null,
    sec: new SecClient({ userAgent: "Markavi test@example.com", minIntervalMs: 0, fetchImpl: recordedFetch([{ match: "https://www.sec.gov/files/company_tickers.json", body: { "0": { cik_str: 1768267, ticker: "CRNC", title: "Cerence Inc." } } }], calls) }),
    fetchImpl: recordedFetch(freeRoutes, calls),
    disabled,
  });
}

async function usageRows() {
  const { rows } = await db.execute("SELECT step, kind, provider, credits, status FROM usage_events ORDER BY created_at, rowid");
  return rows.map((r) => [r.step, r.kind, r.provider, r.credits, r.status]);
}


beforeEach(() => resetOutOfCredits());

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
