import { assertPublicUrl } from "@/backend/net/safe-fetch";
import {
  capText,
  failureFromStatus,
  ProviderError,
  type PageContent,
  type ProviderCost,
  type ProviderFailure,
  type SearchResult,
} from "@/backend/sources/types";

/**
 * Tavily, the second search service with a free monthly allowance (1,000
 * credits, reset on the 1st of each month). Used only when Firecrawl fails,
 * for web search, news and page reading. Docs: https://docs.tavily.com
 */

export interface TavilyOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface TavilyUsage {
  plan: string | null;
  used: number | null;
  limit: number | null;
}

/** Tavily uses 432 and 433 when the plan's or pay-as-you-go limit is reached. */
function tavilyFailure(status: number): ProviderFailure {
  if (status === 432 || status === 433) return "out_of_credits";
  return failureFromStatus(status);
}

export class TavilyClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: TavilyOptions) {
    this.baseUrl = options.baseUrl ?? "https://api.tavily.com";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async call(path: string, init: { method: "GET" | "POST"; body?: unknown }, timeoutMs: number): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method,
        headers: { Authorization: `Bearer ${this.options.apiKey}`, "Content-Type": "application/json" },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new ProviderError("tavily", "unavailable", timedOut ? "timed out" : "could not be reached");
    }
    const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !json) {
      const detail = json?.detail as { error?: string } | string | undefined;
      const message = typeof detail === "string" ? detail : detail?.error ?? `HTTP ${response.status}`;
      throw new ProviderError("tavily", response.ok ? "bad_response" : tavilyFailure(response.status), message.slice(0, 200));
    }
    return json;
  }

  async search(query: string, opts: { kind: "web" | "news"; limit?: number }): Promise<{ results: SearchResult[]; cost: ProviderCost }> {
    const json = await this.call(
      "/search",
      {
        method: "POST",
        body: {
          query,
          topic: opts.kind === "news" ? "news" : "general",
          search_depth: "basic", // 1 credit; "advanced" costs 2
          max_results: Math.min(opts.limit ?? 5, 20),
          include_answer: false,
          include_raw_content: false,
          include_usage: true,
        },
      },
      30_000,
    );
    const items = (json.results ?? []) as { url?: string; title?: string; content?: string; published_date?: string }[];
    const results = items
      .filter((item): item is typeof item & { url: string } => typeof item.url === "string")
      .map((item) => ({
        url: item.url,
        title: (item.title ?? item.url).trim(),
        snippet: (item.content ?? "").trim().slice(0, 500),
        published: item.published_date ?? null,
      }));
    return { results, cost: { credits: usageCredits(json) } };
  }

  async extract(url: string): Promise<{ page: PageContent; cost: ProviderCost }> {
    try {
      assertPublicUrl(url);
    } catch (error) {
      throw new ProviderError("tavily", "blocked", error instanceof Error ? error.message : "address refused");
    }
    const json = await this.call(
      "/extract",
      { method: "POST", body: { urls: [url], extract_depth: "basic", format: "markdown", include_usage: true } },
      40_000,
    );
    const result = ((json.results ?? []) as { url?: string; raw_content?: string }[])[0];
    if (!result?.raw_content?.trim()) {
      const failed = ((json.failed_results ?? []) as { error?: string }[])[0];
      const message = failed?.error ?? "the page had no readable text";
      throw new ProviderError("tavily", /\b(404|410)\b|page not found/i.test(message) ? "not_found" : "no_results", message);
    }
    const { text, truncated } = capText(result.raw_content.trim());
    const heading = text.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? "";
    return {
      page: { url, finalUrl: result.url ?? url, title: heading, text, truncated },
      cost: { credits: usageCredits(json) },
    };
  }

  /** Credits used and the limit for this month. Does not spend credits. */
  async usage(): Promise<TavilyUsage> {
    const json = await this.call("/usage", { method: "GET" }, 15_000);
    const account = (json.account ?? {}) as { current_plan?: string; plan_usage?: number; plan_limit?: number };
    const key = (json.key ?? {}) as { usage?: number; limit?: number | null };
    return {
      plan: account.current_plan ?? null,
      used: account.plan_usage ?? key.usage ?? null,
      limit: account.plan_limit ?? key.limit ?? null,
    };
  }
}

function usageCredits(json: Record<string, unknown>): number | null {
  const usage = json.usage as { credits?: unknown } | undefined;
  return typeof usage?.credits === "number" ? usage.credits : null;
}
