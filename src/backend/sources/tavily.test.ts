import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/backend/db";
import { FetchCache } from "@/backend/sources/cache";
import { FirecrawlClient } from "@/backend/sources/firecrawl";
import { TavilyClient } from "@/backend/sources/tavily";
import { recordedFetch, type Recorded } from "@/backend/sources/test-helpers";
import { describeSourceUsed, SourceTools, resetOutOfCredits } from "@/backend/sources/tools";
import { UsageRecorder } from "@/backend/usage/recorder";

const TAVILY = "https://api.tavily.test";
const FIRECRAWL = "https://api.firecrawl.test/v2";

const tavily = (routes: Recorded[], calls: string[] = []) =>
  new TavilyClient({ apiKey: "tvly-test", baseUrl: TAVILY, fetchImpl: recordedFetch(routes, calls) });


beforeEach(() => resetOutOfCredits());

describe("TavilyClient", () => {
  it("searches the web with basic depth and reports credits", async () => {
    const calls: string[] = [];
    const { results, cost } = await tavily(
      [{ match: `${TAVILY}/search`, body: { results: [{ url: "https://cerence.com/", title: "Cerence", content: "Voice AI for cars", score: 0.9 }], usage: { credits: 1 } } }],
      calls,
    ).search("in-car voice", { kind: "web", limit: 3 });
    expect(results).toEqual([{ url: "https://cerence.com/", title: "Cerence", snippet: "Voice AI for cars", published: null }]);
    expect(cost.credits).toBe(1);
    expect(JSON.parse(calls[0].slice(calls[0].indexOf(" ") + 1))).toMatchObject({ topic: "general", search_depth: "basic", max_results: 3, include_usage: true });
  });

  it("searches news with dates", async () => {
    const calls: string[] = [];
    const { results } = await tavily([{ match: `${TAVILY}/search`, body: { results: [{ url: "https://n.test/a", title: "BYD", content: "…", published_date: "Wed, 08 Apr 2026" }] } }], calls).search("Cerence BYD", { kind: "news" });
    expect(results[0].published).toBe("Wed, 08 Apr 2026");
    expect(calls[0]).toMatch(/"topic":"news"/);
  });

  it("reads a page and takes its first heading as the title", async () => {
    const { page, cost } = await tavily([
      { match: `${TAVILY}/extract`, body: { results: [{ url: "https://shop.test/prices", raw_content: "# Prices\nBox: 49,99 €" }], failed_results: [], usage: { credits: 0 } } },
    ]).extract("https://shop.test/prices");
    expect(page).toMatchObject({ title: "Prices", text: "# Prices\nBox: 49,99 €", truncated: false });
    expect(cost.credits).toBe(0);
  });

  it("reports a page Tavily could not read", async () => {
    await expect(
      tavily([{ match: `${TAVILY}/extract`, body: { results: [], failed_results: [{ url: "https://x.test", error: "Failed to retrieve content" }] } }]).extract("https://x.test/"),
    ).rejects.toMatchObject({ failure: "no_results", message: "Tavily: Failed to retrieve content" });
  });

  it.each([
    [432, "out_of_credits"],
    [433, "out_of_credits"],
    [401, "not_configured"],
    [429, "rate_limited"],
  ])("turns HTTP %i into %s", async (status, failure) => {
    const error = await tavily([{ match: `${TAVILY}/search`, status, body: { detail: { error: "limit" } } }]).search("x", { kind: "web" }).catch((e) => e);
    expect(error.failure).toBe(failure);
  });

  it("refuses to send a private address to Tavily", async () => {
    await expect(tavily([]).extract("http://127.0.0.1/")).rejects.toMatchObject({ failure: "blocked" });
  });

  it("reads this month's usage without spending credits", async () => {
    const usage = await tavily([
      { match: `${TAVILY}/usage`, body: { key: { usage: 12, limit: null }, account: { current_plan: "Researcher", plan_usage: 40, plan_limit: 1000 } } },
    ]).usage();
    expect(usage).toEqual({ plan: "Researcher", used: 40, limit: 1000 });
  });
});

describe("Tavily in the backup order", () => {
  let db: Client;
  beforeEach(async () => {
    db = await openDatabase(":memory:");
  });

  const tools = (firecrawl: Recorded[], tavilyRoutes: Recorded[], free: Recorded[] = []) =>
    new SourceTools({
      runId: "run-1",
      recorder: new UsageRecorder(db),
      cache: new FetchCache(db),
      firecrawl: new FirecrawlClient({ apiKey: "fc", baseUrl: FIRECRAWL, fetchImpl: recordedFetch(firecrawl) }),
      tavily: tavily(tavilyRoutes),
      sec: null,
      fetchImpl: recordedFetch(free),
    });

  const firecrawlDown: Recorded[] = [{ match: FIRECRAWL, status: 402, body: { success: false } }];

  it("web search: Firecrawl, then Tavily, before DuckDuckGo", async () => {
    const result = await tools(firecrawlDown, [{ match: `${TAVILY}/search`, body: { results: [{ url: "https://a.test/", title: "A" }], usage: { credits: 1 } } }]).search("x", { kind: "web" });
    expect(result.provider).toBe("tavily");
    expect(describeSourceUsed(result)).toBe("Source used: Tavily (Firecrawl unavailable: out of credits)");
    const { rows } = await db.execute("SELECT provider, credits, status FROM usage_events ORDER BY rowid");
    expect(rows.map((r) => [r.provider, r.credits, r.status])).toEqual([
      ["firecrawl", null, "error"],
      ["tavily", 1, "ok"],
    ]);
  });

  it("web search: DuckDuckGo when Tavily is out of credits too", async () => {
    const result = await tools(
      firecrawlDown,
      [{ match: `${TAVILY}/search`, status: 432, body: { detail: { error: "plan limit" } } }],
      [{ match: "https://html.duckduckgo.com/html/", body: `<div class="result"><a class="result__a" href="https://b.test/">B</a></div>` }],
    ).search("x", { kind: "web" });
    expect(result.provider).toBe("duckduckgo");
    expect(describeSourceUsed(result)).toBe("Source used: DuckDuckGo (Firecrawl unavailable: out of credits; Tavily unavailable: out of credits)");
  });

  it("news: Google News comes before Tavily, so free news does not spend Tavily credits", async () => {
    const result = await tools(
      firecrawlDown,
      [{ match: `${TAVILY}/search`, body: { results: [{ url: "https://t.test/", title: "T" }] } }],
      [{ match: "https://news.google.com/rss", body: "<rss><channel><item><title>G</title><link>https://g.test/</link></item></channel></rss>", contentType: "application/rss+xml" }],
    ).search("x", { kind: "news" });
    expect(result.provider).toBe("google_news");
  });

  it("news: Tavily when Google News has nothing", async () => {
    const result = await tools(
      firecrawlDown,
      [{ match: `${TAVILY}/search`, body: { results: [{ url: "https://t.test/", title: "T" }] } }],
      [{ match: "https://news.google.com/rss", body: "<rss><channel></channel></rss>", contentType: "application/rss+xml" }],
    ).search("x", { kind: "news" });
    expect(result.provider).toBe("tavily");
  });

  it("page reading: Tavily before the direct download", async () => {
    const result = await tools(firecrawlDown, [{ match: `${TAVILY}/extract`, body: { results: [{ url: "https://s.test/", raw_content: "# S\ntext" }] } }]).readPage("https://s.test/");
    expect(result.provider).toBe("tavily");
  });
});
