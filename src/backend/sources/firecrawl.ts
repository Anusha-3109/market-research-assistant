import { assertPublicUrl } from "@/backend/net/safe-fetch";
import {
  capText,
  failureFromStatus,
  ProviderError,
  type PageContent,
  type ProviderCost,
  type SearchResult,
} from "@/backend/sources/types";

/** A 404 page with less text than this is treated as "does not exist". */
export const GONE_MAX_CHARS = 300;

/**
 * Firecrawl's v2 API: web and news search, and page reading in a real
 * browser (so prices that load with JavaScript can be read).
 * Docs: https://docs.firecrawl.dev
 */

export interface FirecrawlOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface FirecrawlSearchOptions {
  kind: "web" | "news";
  limit?: number;
  /** Two-letter country code, e.g. "DE", to rank local results first. */
  country?: string;
  /** Time filter, e.g. "qdr:y" for the past year (web results only). */
  tbs?: string;
}

interface SearchItem {
  url?: string;
  title?: string;
  description?: string;
  snippet?: string;
  date?: string;
}

export class FirecrawlClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: FirecrawlOptions) {
    this.baseUrl = options.baseUrl ?? "https://api.firecrawl.dev/v2";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async post(path: string, body: unknown, timeoutMs: number): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.options.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new ProviderError("firecrawl", "unavailable", timedOut ? "timed out" : "could not be reached");
    }
    const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !json || json.success === false) {
      const failure = response.ok ? "bad_response" : failureFromStatus(response.status);
      const detail = typeof json?.error === "string" ? json.error.slice(0, 200) : `HTTP ${response.status}`;
      throw new ProviderError("firecrawl", failure, detail);
    }
    return json;
  }

  async search(query: string, opts: FirecrawlSearchOptions): Promise<{ results: SearchResult[]; cost: ProviderCost }> {
    const json = await this.post(
      "/search",
      {
        query,
        limit: opts.limit ?? 5,
        sources: [{ type: opts.kind }],
        ...(opts.country ? { country: opts.country } : {}),
        ...(opts.tbs && opts.kind === "web" ? { tbs: opts.tbs } : {}),
        ignoreInvalidURLs: true,
        timeout: 30_000,
      },
      40_000,
    );
    const data = (json.data ?? {}) as Record<string, SearchItem[] | undefined>;
    const results = (data[opts.kind] ?? [])
      .filter((item): item is SearchItem & { url: string } => typeof item.url === "string")
      .map((item) => ({
        url: item.url,
        title: (item.title ?? item.url).trim(),
        snippet: (item.description ?? item.snippet ?? "").trim(),
        published: item.date ?? null,
      }));
    return { results, cost: { credits: typeof json.creditsUsed === "number" ? json.creditsUsed : null } };
  }

  async scrape(url: string): Promise<{ page: PageContent; cost: ProviderCost }> {
    try {
      assertPublicUrl(url);
    } catch (error) {
      throw new ProviderError("firecrawl", "blocked", error instanceof Error ? error.message : "address refused");
    }
    const json = await this.post(
      "/scrape",
      { url, formats: ["markdown"], onlyMainContent: true, timeout: 45_000 },
      55_000,
    );
    const data = (json.data ?? {}) as { markdown?: string; metadata?: Record<string, unknown> };
    const metadata = data.metadata ?? {};
    const status = typeof metadata.statusCode === "number" ? metadata.statusCode : 200;
    if (status >= 400) {
      // Some single-page apps answer 404 but still show the page; only a 404 with (almost) no text means "does not exist".
      const gone = (status === 404 || status === 410) && (data.markdown ?? "").trim().length < GONE_MAX_CHARS;
      throw new ProviderError("firecrawl", gone ? "not_found" : "unavailable", `the page answered HTTP ${status}`);
    }
    const markdown = (data.markdown ?? "").trim();
    if (markdown === "") throw new ProviderError("firecrawl", "no_results", "the page had no readable text");
    const { text, truncated } = capText(markdown);
    const credits =
      typeof metadata.creditsUsed === "number" ? metadata.creditsUsed : typeof json.creditsUsed === "number" ? json.creditsUsed : null;
    return {
      page: {
        url,
        finalUrl: typeof metadata.url === "string" ? metadata.url : typeof metadata.sourceURL === "string" ? metadata.sourceURL : url,
        title: typeof metadata.title === "string" ? metadata.title.trim() : "",
        text,
        truncated,
      },
      cost: { credits },
    };
  }
}
