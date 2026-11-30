import * as cheerio from "cheerio";
import { XMLParser } from "fast-xml-parser";
import { safeFetch, type FetchImpl, type SafeResponse } from "@/lib/net/safe-fetch";
import { htmlToText } from "@/lib/sources/html";
import {
  capText,
  failureFromStatus,
  ProviderError,
  type PageContent,
  type ProviderName,
  type SearchResult,
} from "@/lib/sources/types";

/**
 * The free backups, used when Firecrawl fails or runs out of credits.
 * They need no key. A generic app name is sent as the User-Agent; no
 * personal contact details go to these services.
 */

const USER_AGENT = "Markavi/0.1 (market research assistant)";

async function get(
  provider: ProviderName,
  url: string,
  fetchImpl?: FetchImpl,
  init: { method?: "GET" | "POST"; body?: string; headers?: Record<string, string> } = {},
): Promise<SafeResponse> {
  let response: SafeResponse;
  try {
    response = await safeFetch(
      url,
      { ...init, headers: { "User-Agent": USER_AGENT, ...init.headers }, timeoutMs: 15_000 },
      fetchImpl,
    );
  } catch (error) {
    const blocked = error instanceof Error && (error.name === "BlockedUrlError" || error.name === "FetchLimitError");
    throw new ProviderError(provider, blocked ? "blocked" : "unavailable", error instanceof Error ? error.message : "request failed");
  }
  if (response.status >= 400) {
    throw new ProviderError(provider, failureFromStatus(response.status), `HTTP ${response.status}`);
  }
  return response;
}

// ------------------------------------------------------------ news (RSS)

export async function googleNewsSearch(
  query: string,
  opts: { limit?: number; country?: string } = {},
  fetchImpl?: FetchImpl,
): Promise<SearchResult[]> {
  const gl = (opts.country ?? "US").toUpperCase();
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-${gl}&gl=${gl}&ceid=${gl}:en`;
  const response = await get("google_news", url, fetchImpl);
  const parsed = new XMLParser({ ignoreAttributes: false }).parse(response.text) as {
    rss?: { channel?: { item?: unknown } };
  };
  const raw = parsed.rss?.channel?.item;
  const items = (Array.isArray(raw) ? raw : raw ? [raw] : []) as {
    title?: string;
    link?: string;
    pubDate?: string;
    source?: string | { "#text"?: string };
  }[];
  const results = items
    .filter((item) => typeof item.link === "string")
    .slice(0, opts.limit ?? 5)
    .map((item) => {
      const sourceName = typeof item.source === "string" ? item.source : item.source?.["#text"];
      const date = item.pubDate ? new Date(item.pubDate) : null;
      return {
        url: item.link!,
        title: String(item.title ?? item.link).trim(),
        snippet: sourceName ? `Published by ${sourceName}` : "",
        published: date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : null,
      };
    });
  if (results.length === 0) throw new ProviderError("google_news", "no_results", "no news found");
  return results;
}

// ------------------------------------------------- web search (best effort)

/**
 * DuckDuckGo's HTML page. There is no official free API, so this can break
 * or be rate-limited; it is only used when Firecrawl is unavailable.
 */
export async function duckDuckGoSearch(query: string, opts: { limit?: number } = {}, fetchImpl?: FetchImpl): Promise<SearchResult[]> {
  const response = await get("duckduckgo", "https://html.duckduckgo.com/html/", fetchImpl, {
    method: "POST",
    body: new URLSearchParams({ q: query }).toString(),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  // DuckDuckGo answers automated requests it does not trust with HTTP 202
  // and a bot-check page instead of results.
  if (response.status === 202) {
    throw new ProviderError("duckduckgo", "rate_limited", "asked for a bot check (HTTP 202) instead of returning results");
  }
  const $ = cheerio.load(response.text);
  const results: SearchResult[] = [];
  $(".result").each((_, el) => {
    const link = $(el).find("a.result__a").first();
    const href = link.attr("href");
    if (!href) return;
    let url = href;
    try {
      const parsed = new URL(href, "https://duckduckgo.com");
      url = parsed.searchParams.get("uddg") ?? parsed.toString();
    } catch {
      return;
    }
    if (!/^https?:\/\//.test(url) || url.includes("duckduckgo.com/y.js")) return; // skip ads
    results.push({
      url,
      title: link.text().trim(),
      snippet: $(el).find(".result__snippet").text().trim(),
      published: null,
    });
  });
  const limited = results.slice(0, opts.limit ?? 5);
  if (limited.length === 0) throw new ProviderError("duckduckgo", "no_results", "no results (the page layout may have changed)");
  return limited;
}

// ------------------------------------------------------- page reading

export async function plainRead(url: string, fetchImpl?: FetchImpl): Promise<PageContent> {
  const response = await get("plain_reader", url, fetchImpl, {
    headers: { Accept: "text/html,application/xhtml+xml,text/plain;q=0.9" },
  });
  const isHtml = response.contentType.includes("html") || /^\s*</.test(response.text);
  const { title, text } = isHtml ? htmlToText(response.text) : { title: "", text: response.text.trim() };
  if (text === "") throw new ProviderError("plain_reader", "no_results", "the page had no readable text (it may need JavaScript)");
  const capped = capText(text);
  return { url, finalUrl: response.finalUrl, title, ...capped };
}

// ---------------------------------------------------------- Wikipedia

export interface CompanyBasics {
  title: string;
  description: string | null;
  summary: string;
  url: string;
}

export async function wikipediaLookup(name: string, fetchImpl?: FetchImpl): Promise<CompanyBasics> {
  const search = await get(
    "wikipedia",
    `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=1&srsearch=${encodeURIComponent(name)}`,
    fetchImpl,
  );
  const hit = (JSON.parse(search.text) as { query?: { search?: { title: string }[] } }).query?.search?.[0];
  if (!hit) throw new ProviderError("wikipedia", "no_results", `no article for "${name}"`);
  const summary = await get(
    "wikipedia",
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`,
    fetchImpl,
  );
  const body = JSON.parse(summary.text) as {
    title?: string;
    description?: string;
    extract?: string;
    content_urls?: { desktop?: { page?: string } };
  };
  if (!body.extract) throw new ProviderError("wikipedia", "no_results", `no summary for "${hit.title}"`);
  return {
    title: body.title ?? hit.title,
    description: body.description ?? null,
    summary: body.extract,
    url: body.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`,
  };
}
