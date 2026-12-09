import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/backend/db";
import { FetchCache } from "@/backend/sources/cache";
import { FirecrawlClient } from "@/backend/sources/firecrawl";
import { SerperClient } from "@/backend/sources/serper";
import { TavilyClient } from "@/backend/sources/tavily";
import { recordedFetch, type Recorded } from "@/backend/sources/test-helpers";
import { describeSourceUsed, resetOutOfCredits, SourceTools } from "@/backend/sources/tools";
import { UsageRecorder } from "@/backend/usage/recorder";

const SERPER = "https://serper.test";
const TAVILY = "https://api.tavily.test";
const FIRECRAWL = "https://api.firecrawl.test/v2";

const serper = (routes: Recorded[], calls: string[] = []) =>
  new SerperClient({ apiKey: "serper-test", baseUrl: SERPER, fetchImpl: recordedFetch(routes, calls) });

const body = (call: string) => JSON.parse(call.slice(call.indexOf(" ") + 1));

beforeEach(() => resetOutOfCredits());

describe("SerperClient", () => {
  it("searches the web, at most 10 results, and reports credits", async () => {
    const calls: string[] = [];
    const { results, cost } = await serper(
      [{ match: `${SERPER}/search`, body: { organic: [{ title: "Cerence", link: "https://cerence.com/", snippet: "Voice AI for cars", position: 1 }], credits: 1 } }],
      calls,
    ).search("in-car voice", { kind: "web", limit: 25, country: "DE" });
    expect(results).toEqual([{ url: "https://cerence.com/", title: "Cerence", snippet: "Voice AI for cars", published: null }]);
    expect(cost.credits).toBe(1);
    expect(body(calls[0])).toEqual({ q: "in-car voice", num: 10, gl: "de" });
  });

  it("searches news with dates, and sends no country that is not a two-letter code", async () => {
    const calls: string[] = [];
    const { results, cost } = await serper(
      [{ match: `${SERPER}/news`, body: { news: [{ title: "BYD", link: "https://n.test/a", snippet: "…", date: "2 weeks ago", source: "N" }] } }],
      calls,
    ).search("Cerence BYD", { kind: "news", country: "Germany" });
    expect(results[0]).toMatchObject({ url: "https://n.test/a", published: "2 weeks ago" });
    expect(cost.credits).toBe(1); // counted as one when Serper does not say
    expect(body(calls[0])).toEqual({ q: "Cerence BYD", num: 5 });
  });

  it("drops results without a web address", async () => {
    const { results } = await serper([{ match: `${SERPER}/search`, body: { organic: [{ title: "x" }, { title: "y", link: "javascript:alert(1)" }] } }]).search("x", { kind: "web" });
    expect(results).toEqual([]);
  });

  it.each([
    [400, "Not enough credits", "out_of_credits"],
    [401, "Unauthorized.", "not_configured"],
    [403, "Unauthorized.", "not_configured"],
    [429, "Too many requests", "rate_limited"],
    [500, "Server error", "unavailable"],
    [400, "Query is required", "bad_response"],
  ])("turns HTTP %i (%s) into %s", async (status, message, failure) => {
    const error = await serper([{ match: `${SERPER}/search`, status, body: { message, statusCode: status } }]).search("x", { kind: "web" }).catch((e) => e);
    expect(error.failure).toBe(failure);
    expect(error.message).toBe(`Serper (Google results): ${message}`);
  });

  it("reports a service that cannot be reached", async () => {
    const failing = new SerperClient({
      apiKey: "serper-test",
      baseUrl: SERPER,
      fetchImpl: (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    });
    await expect(failing.search("x", { kind: "web" })).rejects.toMatchObject({ failure: "unavailable" });
  });
});

describe("Serper in the backup order", () => {
  let db: Client;
  beforeEach(async () => {
    db = await openDatabase(":memory:");
  });

  const firecrawlDown: Recorded[] = [{ match: FIRECRAWL, status: 402, body: { success: false } }];
  const tools = (serperRoutes: Recorded[], tavilyRoutes: Recorded[], free: Recorded[] = [], disabled: ("serper" | "tavily")[] = []) =>
    new SourceTools({
      runId: "run-1",
      recorder: new UsageRecorder(db),
      cache: new FetchCache(db),
      firecrawl: new FirecrawlClient({ apiKey: "fc", baseUrl: FIRECRAWL, fetchImpl: recordedFetch(firecrawlDown) }),
      serper: serper(serperRoutes),
      tavily: new TavilyClient({ apiKey: "tvly-test", baseUrl: TAVILY, fetchImpl: recordedFetch(tavilyRoutes) }),
      sec: null,
      fetchImpl: recordedFetch(free),
      disabled,
    });

  const tavilyFinds: Recorded[] = [{ match: `${TAVILY}/search`, body: { results: [{ url: "https://t.test/", title: "T" }], usage: { credits: 1 } } }];

  it("web search: Serper after Firecrawl and before Tavily, with its credits recorded", async () => {
    const result = await tools([{ match: `${SERPER}/search`, body: { organic: [{ title: "S", link: "https://s.test/" }], credits: 1 } }], tavilyFinds).search("x", { kind: "web" });
    expect(result.provider).toBe("serper");
    expect(describeSourceUsed(result)).toBe("Source used: Serper (Google results) (Firecrawl unavailable: out of credits)");
    const { rows } = await db.execute("SELECT provider, credits, status FROM usage_events ORDER BY rowid");
    expect(rows.map((r) => [r.provider, r.credits, r.status])).toEqual([
      ["firecrawl", null, "error"],
      ["serper", 1, "ok"],
    ]);
  });

  it("web search: Tavily when Serper is out of credits", async () => {
    const result = await tools([{ match: `${SERPER}/search`, status: 400, body: { message: "Not enough credits" } }], tavilyFinds).search("x", { kind: "web" });
    expect(result.provider).toBe("tavily");
    expect(describeSourceUsed(result)).toContain("Serper (Google results) unavailable: out of credits");
  });

  it("web search: Tavily when Serper is turned off", async () => {
    const result = await tools([{ match: `${SERPER}/search`, body: { organic: [{ title: "S", link: "https://s.test/" }] } }], tavilyFinds, [], ["serper"]).search("x", { kind: "web" });
    expect(result.provider).toBe("tavily");
  });

  it("news: Google News first (free), then Serper before Tavily", async () => {
    const emptyNews: Recorded[] = [{ match: "https://news.google.com/rss", body: "<rss><channel></channel></rss>", contentType: "application/rss+xml" }];
    const result = await tools([{ match: `${SERPER}/news`, body: { news: [{ title: "S", link: "https://s.test/" }] } }], tavilyFinds, emptyNews).search("x", { kind: "news" });
    expect(result.provider).toBe("serper");
  });
});
