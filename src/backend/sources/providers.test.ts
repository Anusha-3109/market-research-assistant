import { describe, expect, it } from "vitest";
import { FirecrawlClient } from "@/backend/sources/firecrawl";
import { duckDuckGoSearch, googleNewsSearch, plainRead, wikipediaLookup } from "@/backend/sources/free";
import { htmlToText } from "@/backend/sources/html";
import { recordedFetch } from "@/backend/sources/test-helpers";
import { ProviderError } from "@/backend/sources/types";

describe("htmlToText", () => {
  it("keeps visible text and line breaks, drops scripts, styles, forms and hidden parts", () => {
    const { title, text } = htmlToText(`
      <html><head><title>Plans</title><style>.x{}</style><script>steal()</script></head>
      <body><nav>Menu</nav><main><h1>Our plans</h1><p>Basic: 9,99 €</p><p>Pro:<br>19,99 €</p>
      <div hidden>secret</div><div style="display:none">also secret</div><form><input value="x"></form></main></body></html>`);
    expect(title).toBe("Plans");
    expect(text).toBe("Our plans\nBasic: 9,99 €\nPro:\n19,99 €");
    expect(text).not.toMatch(/steal|secret|Menu/);
  });
});

describe("FirecrawlClient", () => {
  const client = (routes: Parameters<typeof recordedFetch>[0], calls: string[] = []) =>
    new FirecrawlClient({ apiKey: "fc-test", baseUrl: "https://api.firecrawl.test/v2", fetchImpl: recordedFetch(routes, calls) });

  it("searches the web and reports credits", async () => {
    const calls: string[] = [];
    const { results, cost } = await client(
      [{ match: "https://api.firecrawl.test/v2/search", body: { success: true, creditsUsed: 2, data: { web: [{ url: "https://cerence.com/", title: "Cerence AI", description: "In-car voice", position: 1 }] } } }],
      calls,
    ).search("in-car voice assistant suppliers", { kind: "web", limit: 3, country: "US" });
    expect(results).toEqual([{ url: "https://cerence.com/", title: "Cerence AI", snippet: "In-car voice", published: null }]);
    expect(cost.credits).toBe(2);
    expect(JSON.parse(calls[0].split(" ").slice(1).join(" "))).toMatchObject({ query: "in-car voice assistant suppliers", limit: 3, sources: [{ type: "web" }], country: "US" });
  });

  it("reads news results from the news group", async () => {
    const { results } = await client([
      { match: "https://api.firecrawl.test/v2/search", body: { success: true, data: { news: [{ url: "https://news.test/a", title: "BYD picks Cerence", snippet: "…", date: "2 weeks ago" }] } } },
    ]).search("Cerence BYD", { kind: "news" });
    expect(results[0]).toMatchObject({ title: "BYD picks Cerence", published: "2 weeks ago" });
  });

  it("reads a page as markdown", async () => {
    const { page, cost } = await client([
      { match: "https://api.firecrawl.test/v2/scrape", body: { success: true, data: { markdown: "# Prices\n€9.99 a month", metadata: { title: "Prices", url: "https://shop.test/prices", statusCode: 200, creditsUsed: 1 } } } },
    ]).scrape("https://shop.test/prices");
    expect(page).toMatchObject({ title: "Prices", text: "# Prices\n€9.99 a month", finalUrl: "https://shop.test/prices", truncated: false });
    expect(cost.credits).toBe(1);
  });

  it.each([
    [402, "out_of_credits"],
    [429, "rate_limited"],
    [401, "not_configured"],
    [500, "unavailable"],
  ])("turns HTTP %i into %s", async (status, failure) => {
    const error = await client([{ match: "https://api.firecrawl.test/v2/search", status, body: { success: false, error: "nope" } }])
      .search("x", { kind: "web" })
      .catch((e) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.failure).toBe(failure);
  });

  it("treats a page that answered 404 as a failure", async () => {
    const error = await client([
      { match: "https://api.firecrawl.test/v2/scrape", body: { success: true, data: { markdown: "Not found", metadata: { statusCode: 404 } } } },
    ])
      .scrape("https://shop.test/missing")
      .catch((e) => e);
    expect(error).toBeInstanceOf(ProviderError);
  });

  it("refuses to send a private address to Firecrawl", async () => {
    await expect(client([]).scrape("http://192.168.0.1/admin")).rejects.toThrow(/private or reserved/);
  });
});

describe("free backups", () => {
  it("reads Google News RSS", async () => {
    const rss = `<?xml version="1.0"?><rss><channel>
      <item><title>Cerence wins BYD deal</title><link>https://news.google.com/articles/a1</link><pubDate>Wed, 08 Apr 2026 12:00:00 GMT</pubDate><source url="https://x.test">Auto News</source></item>
      <item><title>Second</title><link>https://news.google.com/articles/a2</link></item>
    </channel></rss>`;
    const results = await googleNewsSearch("Cerence BYD", { limit: 5 }, recordedFetch([{ match: "https://news.google.com/rss/search", body: rss, contentType: "application/rss+xml" }]));
    expect(results).toEqual([
      { url: "https://news.google.com/articles/a1", title: "Cerence wins BYD deal", snippet: "Published by Auto News", published: "2026-04-08" },
      { url: "https://news.google.com/articles/a2", title: "Second", snippet: "", published: null },
    ]);
  });

  it("reads DuckDuckGo results and skips ads", async () => {
    const html = `<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.soundhound.com%2F">SoundHound</a><a class="result__snippet">Voice AI</a></div>
      <div class="result"><a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Ad</a></div>`;
    const results = await duckDuckGoSearch("voice AI", {}, recordedFetch([{ match: "https://html.duckduckgo.com/html/", body: html }]));
    expect(results).toEqual([{ url: "https://www.soundhound.com/", title: "SoundHound", snippet: "Voice AI", published: null }]);
  });

  it("says so when DuckDuckGo returns no results", async () => {
    await expect(duckDuckGoSearch("x", {}, recordedFetch([{ match: "https://html.duckduckgo.com/html/", body: "<html></html>" }]))).rejects.toMatchObject({
      failure: "no_results",
    });
  });

  it("reports DuckDuckGo's bot check (HTTP 202) as rate limited", async () => {
    await expect(
      duckDuckGoSearch("x", {}, recordedFetch([{ match: "https://html.duckduckgo.com/html/", status: 202, body: "<html><title>DuckDuckGo</title></html>" }])),
    ).rejects.toMatchObject({ failure: "rate_limited" });
  });

  it("reads a page directly", async () => {
    const page = await plainRead("https://shop.test/prices", recordedFetch([{ match: "https://shop.test/prices", body: "<title>Prices</title><p>Box: 49,99 €</p>" }]));
    expect(page).toMatchObject({ title: "Prices", text: "Box: 49,99 €", truncated: false });
  });

  it("explains an empty page, which usually needs JavaScript", async () => {
    await expect(plainRead("https://shop.test/app", recordedFetch([{ match: "https://shop.test/app", body: "<div id=root></div><script>render()</script>" }]))).rejects.toThrow(/JavaScript/);
  });

  it("looks a company up on Wikipedia", async () => {
    const basics = await wikipediaLookup(
      "Cerence",
      recordedFetch([
        { match: "https://en.wikipedia.org/w/api.php", body: { query: { search: [{ title: "Cerence" }] } } },
        { match: "https://en.wikipedia.org/api/rest_v1/page/summary/Cerence", body: { title: "Cerence", description: "American technology company", extract: "Cerence Inc. is …", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Cerence" } } } },
      ]),
    );
    expect(basics).toEqual({ title: "Cerence", description: "American technology company", summary: "Cerence Inc. is …", url: "https://en.wikipedia.org/wiki/Cerence" });
  });
});
