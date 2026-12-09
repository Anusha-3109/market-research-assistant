import * as cheerio from "cheerio";
import { XMLParser } from "fast-xml-parser";
import { assertPublicUrl, safeFetch, type FetchImpl, type SafeResponse } from "@/backend/net/safe-fetch";
import { htmlToText } from "@/backend/sources/html";
import {
  capText,
  failureFromStatus,
  ProviderError,
  type PageContent,
  type ProviderName,
  type SearchResult,
} from "@/backend/sources/types";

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
  init: { method?: "GET" | "POST"; body?: string; headers?: Record<string, string>; maxBytes?: number } = {},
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
    // A page that answers 404 or 410 does not exist; for an API it would only be a bad request.
    const gone = provider === "plain_reader" && (response.status === 404 || response.status === 410);
    throw new ProviderError(provider, gone ? "not_found" : failureFromStatus(response.status), `HTTP ${response.status}`);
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

const LINKS_MAX_BYTES = 5 * 1024 * 1024;

export interface PageLink {
  label: string;
  url: string;
}

/**
 * Every link in a page's own HTML, footer included (page reading keeps only the
 * main content, so a legal-notice link in the footer is lost there). Free.
 */
export async function siteLinks(url: string, fetchImpl?: FetchImpl): Promise<PageLink[]> {
  // Large home pages (Prime Video's is about 2 MB) are allowed here: only links are kept, no text.
  const response = await get("plain_reader", url, fetchImpl, { headers: { Accept: "text/html,application/xhtml+xml" }, maxBytes: LINKS_MAX_BYTES });
  const base = response.finalUrl || url;
  const $ = cheerio.load(response.text);
  const links: PageLink[] = [];
  $("a[href]").each((_, el) => {
    let address: URL;
    try {
      address = new URL($(el).attr("href") ?? "", base);
    } catch {
      return;
    }
    if (address.protocol !== "https:" && address.protocol !== "http:") return;
    address.hash = "";
    const label = [$(el).text(), $(el).attr("aria-label"), $(el).attr("title")].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    links.push({ label: label.slice(0, 120), url: address.toString() });
  });
  if (links.length === 0) throw new ProviderError("plain_reader", "no_results", "no links in the page's HTML (it may need JavaScript)");
  return links.slice(0, 500);
}

/** A price a page states for search engines (a schema.org Offer in its JSON-LD). */
export interface PageOffer {
  name: string;
  amount: string;
  currency: string;
  /** What one price is for ("seat"), when the page says. */
  unit: string | null;
}

const oneLine = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The offers in a page's JSON-LD blocks. Plan cards drawn by JavaScript reach the
 * page readers nearly empty (tldv.io/de/pricing: 155 characters), while the HTML
 * states the same prices for search engines ("Pro — billed monthly", 29.00 EUR).
 */
export function offersInHtml(html: string): PageOffer[] {
  const $ = cheerio.load(html);
  const offers: PageOffer[] = [];
  const visit = (node: unknown, product: string | null, depth: number) => {
    if (depth > 10 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const n of node) visit(n, product, depth + 1);
      return;
    }
    const o = node as Record<string, unknown>;
    const types = [o["@type"]].flat().map(String);
    const name = typeof o.name === "string" && o.name.trim() ? oneLine(o.name, 120) : null;
    const price = typeof o.price === "number" ? String(o.price) : typeof o.price === "string" ? o.price.trim() : "";
    if (types.includes("Offer") && /^\d+(\.\d+)?$/.test(price) && typeof o.priceCurrency === "string" && /^[A-Za-z]{3}$/.test(o.priceCurrency)) {
      const spec = o.priceSpecification as Record<string, unknown> | undefined;
      const unit = spec && typeof spec.unitText === "string" && spec.unitText.trim() ? oneLine(spec.unitText, 40) : null;
      offers.push({ name: name ?? product ?? "Offer", amount: price, currency: o.priceCurrency.toUpperCase(), unit });
    }
    const inner = types.some((t) => t === "Product" || t === "SoftwareApplication" || t === "Service") ? (name ?? product) : product;
    for (const [key, value] of Object.entries(o)) if (key !== "priceSpecification") visit(value, inner, depth + 1);
  };
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      visit(JSON.parse($(el).text()), null, 0);
    } catch {
      // Not valid JSON: skipped.
    }
  });
  const seen = new Set<string>();
  return offers
    .filter((p) => {
      const key = `${p.name}|${p.amount}|${p.currency}|${p.unit}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 40);
}

/** The prices a page's own HTML states for search engines (free direct download). */
export async function pageOffers(url: string, fetchImpl?: FetchImpl): Promise<PageOffer[]> {
  const response = await get("plain_reader", url, fetchImpl, { headers: { Accept: "text/html,application/xhtml+xml" }, maxBytes: LINKS_MAX_BYTES });
  const offers = offersInHtml(response.text);
  if (offers.length === 0) throw new ProviderError("plain_reader", "no_results", "no price data in the page's HTML");
  return offers;
}

/** The offers as lines added to the page's text, so a price read from them has a quote in the page. */
export function offersText(offers: readonly PageOffer[]): string {
  if (offers.length === 0) return "";
  const lines = offers.map((o) => `- ${o.name}: ${o.amount} ${o.currency}${o.unit ? ` per ${o.unit}` : ""}`);
  return `\n\nPrices stated in the page's data for search engines:\n${lines.join("\n")}`;
}

/** An archived copy older than this is not used: prices and markets change. */
export const ARCHIVE_MAX_AGE_DAYS = 365;

/**
 * The last free backup: the newest saved copy of the page in the Internet
 * Archive (Wayback Machine), for pages that turn every tool away. The copy
 * keeps the page's own address (so the same-site checks still hold), and its
 * title says it is an archived copy and from which day.
 */
export async function waybackRead(url: string, fetchImpl?: FetchImpl, now: number = Date.now()): Promise<PageContent> {
  // A private or reserved address is never sent to the archive, whatever order the tools run in.
  let page: URL;
  try {
    page = assertPublicUrl(url);
  } catch (error) {
    throw new ProviderError("wayback", "blocked", error instanceof Error ? error.message : "address refused");
  }
  const lookup = await get("wayback", `https://archive.org/wayback/available?url=${encodeURIComponent(url)}`, fetchImpl);
  let closest: { available?: unknown; status?: unknown; timestamp?: unknown } | undefined;
  try {
    closest = (JSON.parse(lookup.text) as { archived_snapshots?: { closest?: typeof closest } }).archived_snapshots?.closest;
  } catch {
    throw new ProviderError("wayback", "bad_response", "the archive's answer was not JSON");
  }
  const timestamp = typeof closest?.timestamp === "string" ? closest.timestamp : "";
  if (!closest?.available || String(closest.status ?? "200") !== "200" || !/^\d{14}$/.test(timestamp)) {
    throw new ProviderError("wayback", "no_results", "no saved copy of this page");
  }
  const dayOf = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
  const tooOld = (ts: string) => now - Date.parse(dayOf(ts)) > ARCHIVE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  if (tooOld(timestamp)) {
    throw new ProviderError("wayback", "no_results", `the newest saved copy is from ${dayOf(timestamp)}, more than a year old`);
  }
  // "id_" asks for the page as it was saved, without the archive's own toolbar.
  const response = await get("wayback", `https://web.archive.org/web/${timestamp}id_/${url}`, fetchImpl, {
    headers: { Accept: "text/html,application/xhtml+xml,text/plain;q=0.9" },
  });
  // The archive may redirect: to another day's copy, or to the copy of the site the page
  // redirected to. Another site's copy is refused (it would pass as the company's own page),
  // and another day's copy must also be less than a year old.
  const landed = /^https:\/\/web\.archive\.org\/web\/(\d{14})id_\/(.+)$/.exec(response.finalUrl);
  let landedHost = "";
  try {
    landedHost = landed ? new URL(landed[2]).hostname.replace(/^www\./, "") : "";
  } catch {
    landedHost = "";
  }
  if (!landed || landedHost !== page.hostname.replace(/^www\./, "")) {
    throw new ProviderError("wayback", "no_results", "the saved copy is of another address");
  }
  const savedTs = landed[1];
  if (tooOld(savedTs)) {
    throw new ProviderError("wayback", "no_results", `the saved copy is from ${dayOf(savedTs)}, more than a year old`);
  }
  const savedAt = dayOf(savedTs);
  const isHtml = response.contentType.includes("html") || /^\s*</.test(response.text);
  const { title, text } = isHtml ? htmlToText(response.text) : { title: "", text: response.text.trim() };
  if (text === "") throw new ProviderError("wayback", "no_results", "the saved copy had no readable text");
  return {
    url,
    finalUrl: url,
    title: `${title || new URL(url).hostname} (Internet Archive copy from ${savedAt})`,
    ...capText(text),
    archived: { url: `https://web.archive.org/web/${savedTs}/${url}`, savedAt },
  };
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
