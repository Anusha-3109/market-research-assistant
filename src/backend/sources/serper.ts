import {
  failureFromStatus,
  ProviderError,
  type ProviderCost,
  type ProviderFailure,
  type SearchResult,
} from "@/backend/sources/types";

/**
 * Serper, Google search results through an API (https://serper.dev). Search only:
 * it does not read pages, so a page found here is read by the next tool in the
 * page order. Tried after Firecrawl and before Tavily for web search and news.
 * One search with up to 10 results costs 1 credit.
 */

export interface SerperOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

/** Serper answers 400 "Not enough credits" when the credits are used up. */
function serperFailure(status: number, message: string): ProviderFailure {
  if (/credit/i.test(message)) return "out_of_credits";
  return failureFromStatus(status);
}

interface SerperItem {
  link?: string;
  title?: string;
  snippet?: string;
  date?: string;
}

export class SerperClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: SerperOptions) {
    this.baseUrl = options.baseUrl ?? "https://google.serper.dev";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async search(
    query: string,
    opts: { kind: "web" | "news"; limit?: number; country?: string },
  ): Promise<{ results: SearchResult[]; cost: ProviderCost }> {
    const num = Math.min(Math.max(opts.limit ?? 5, 1), 10); // more than 10 costs 2 credits
    const gl = opts.country && /^[a-z]{2}$/i.test(opts.country) ? opts.country.toLowerCase() : undefined;
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/${opts.kind === "news" ? "news" : "search"}`, {
        method: "POST",
        headers: { "X-API-KEY": this.options.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ q: query, num, ...(gl ? { gl } : {}) }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new ProviderError("serper", "unavailable", timedOut ? "timed out" : "could not be reached");
    }
    const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !json) {
      const message = typeof json?.message === "string" ? json.message : `HTTP ${response.status}`;
      throw new ProviderError("serper", response.ok ? "bad_response" : serperFailure(response.status, message), message.slice(0, 200));
    }
    const items = (opts.kind === "news" ? json.news : json.organic) as SerperItem[] | undefined;
    const results = (Array.isArray(items) ? items : [])
      .filter((item): item is SerperItem & { link: string } => typeof item.link === "string" && /^https?:\/\//.test(item.link))
      .slice(0, num)
      .map((item) => ({
        url: item.link,
        title: (item.title ?? item.link).trim(),
        snippet: (item.snippet ?? "").trim().slice(0, 500),
        published: item.date ?? null,
      }));
    const credits = typeof json.credits === "number" ? json.credits : 1;
    return { results, cost: { credits } };
  }
}
