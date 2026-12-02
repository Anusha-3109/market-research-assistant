import type { FetchImpl } from "@/lib/net/safe-fetch";
import { toolOf, type ToolName } from "@/lib/sources/switches";
import { cacheKey, FetchCache, TTL } from "@/lib/sources/cache";
import type { FirecrawlClient } from "@/lib/sources/firecrawl";
import { duckDuckGoSearch, googleNewsSearch, plainRead, wikipediaLookup, type CompanyBasics } from "@/lib/sources/free";
import type { CompanyRef, FilingRef, ReportedFigure, SecClient } from "@/lib/sources/sec";
import type { TavilyClient } from "@/lib/sources/tavily";
import {
  PROVIDER_LABEL,
  ProviderError,
  type PageContent,
  type ProviderFailure,
  type ProviderName,
  type SearchResult,
} from "@/lib/sources/types";
import type { UsageRecorder } from "@/lib/usage/recorder";
import type { UsageKind } from "@/lib/usage/types";

/**
 * The one entry point the workflows use to fetch information. For each job
 * it tries the main tool, then the free backup; it reuses recent results from
 * the cache; and it records every attempt (also failed ones) in the usage log.
 */

/** A service that says it is out of credits is skipped for an hour instead of being asked again on every call. */
const OUT_OF_CREDITS_PAUSE_MS = 60 * 60 * 1000;
const outOfCredits = new Map<ProviderName, number>();

/** For tests: forget which services were out of credits. */
export function resetOutOfCredits(): void {
  outOfCredits.clear();
}

export interface Fallback {
  provider: ProviderName;
  failure: ProviderFailure;
  message: string;
}

export interface Fetched<T> {
  value: T;
  provider: ProviderName;
  /** Tools that were tried first and failed, in order. */
  fallbacks: Fallback[];
  fromCache: boolean;
}

/** "Google News RSS (Firecrawl unavailable: out of credits)" */
export function describeSourceUsed(result: Fetched<unknown>): string {
  const label = PROVIDER_LABEL[result.provider] + (result.fromCache ? ", from cache" : "");
  if (result.fallbacks.length === 0) return `Source used: ${label}`;
  const why = result.fallbacks
    .map((f) => (f.failure === "turned_off" ? `${PROVIDER_LABEL[f.provider]} turned off` : `${PROVIDER_LABEL[f.provider]} unavailable: ${f.failure.replace(/_/g, " ")}`))
    .join("; ");
  return `Source used: ${label} (${why})`;
}

export class AllProvidersFailedError extends Error {
  constructor(
    public readonly job: string,
    public readonly fallbacks: Fallback[],
  ) {
    super(
      `All sources failed for ${job}: ` +
        fallbacks.map((f) => `${PROVIDER_LABEL[f.provider]} (${f.failure.replace(/_/g, " ")})`).join(", "),
    );
    this.name = "AllProvidersFailedError";
  }
}

interface Attempt<T> {
  provider: ProviderName;
  run: () => Promise<{ value: T; credits: number | null }>;
}

export interface SourceToolsDeps {
  runId: string;
  recorder: UsageRecorder;
  cache: FetchCache;
  firecrawl: FirecrawlClient | null;
  /** Second service with free monthly credits, tried when Firecrawl fails. */
  tavily?: TavilyClient | null;
  sec: SecClient | null;
  /** For tests: replaces network access of the free backups. */
  fetchImpl?: FetchImpl;
  /** Tools the owner turned off for this run: skipped like a tool without a key. */
  disabled?: readonly ToolName[];
}

export interface SearchOptions {
  kind: "web" | "news";
  limit?: number;
  country?: string;
}

export class SourceTools {
  constructor(private readonly deps: SourceToolsDeps) {}

  async search(query: string, opts: SearchOptions): Promise<Fetched<SearchResult[]>> {
    const { firecrawl, tavily, fetchImpl } = this.deps;
    const limit = opts.limit ?? 5;
    const attempts: Attempt<SearchResult[]>[] = [];
    if (firecrawl) {
      attempts.push({
        provider: "firecrawl",
        run: async () => {
          const { results, cost } = await firecrawl.search(query, { ...opts, limit });
          if (results.length === 0) throw new ProviderError("firecrawl", "no_results", "no results");
          return { value: results, credits: cost.credits };
        },
      });
    }
    const viaTavily: Attempt<SearchResult[]> | null = tavily
      ? {
          provider: "tavily",
          run: async () => {
            const { results, cost } = await tavily.search(query, { kind: opts.kind, limit });
            if (results.length === 0) throw new ProviderError("tavily", "no_results", "no results");
            return { value: results, credits: cost.credits };
          },
        }
      : null;
    if (opts.kind === "news") {
      // News: Firecrawl, then Google News (free, no credits), then Tavily.
      attempts.push({
        provider: "google_news",
        run: async () => ({ value: await googleNewsSearch(query, { limit, country: opts.country }, fetchImpl), credits: 0 }),
      });
      if (viaTavily) attempts.push(viaTavily);
    } else {
      // Web: Firecrawl, then Tavily, then DuckDuckGo (best effort).
      if (viaTavily) attempts.push(viaTavily);
      attempts.push({
        provider: "duckduckgo",
        run: async () => ({ value: await duckDuckGoSearch(query, { limit }, fetchImpl), credits: 0 }),
      });
    }
    return this.withFallback(`${opts.kind} search`, "search", cacheKey("search", { query, ...opts, limit }), TTL.search, attempts);
  }

  /**
   * Reads a page. `preferDirect` tries the free direct download first: for addresses
   * that may not exist (a guessed /impressum), so a missing page costs no credits.
   */
  async readPage(url: string, opts: { preferDirect?: boolean } = {}): Promise<Fetched<PageContent>> {
    const { firecrawl, tavily, fetchImpl } = this.deps;
    const attempts: Attempt<PageContent>[] = [];
    const direct: Attempt<PageContent> = { provider: "plain_reader", run: async () => ({ value: await plainRead(url, fetchImpl), credits: 0 }) };
    if (opts.preferDirect) attempts.push(direct);
    if (firecrawl) {
      attempts.push({
        provider: "firecrawl",
        run: async () => {
          const { page, cost } = await firecrawl.scrape(url);
          return { value: page, credits: cost.credits };
        },
      });
    }
    if (tavily) {
      attempts.push({
        provider: "tavily",
        run: async () => {
          const { page, cost } = await tavily.extract(url);
          return { value: page, credits: cost.credits };
        },
      });
    }
    if (!opts.preferDirect) attempts.push(direct);
    return this.withFallback("page reading", "page_read", cacheKey("page", url), TTL.page, attempts);
  }

  async companyBasics(name: string): Promise<Fetched<CompanyBasics>> {
    return this.withFallback("company basics", "search", cacheKey("wikipedia", name), TTL.page, [
      { provider: "wikipedia", run: async () => ({ value: await wikipediaLookup(name, this.deps.fetchImpl), credits: 0 }) },
    ]);
  }

  // ------------------------------------------------------------ SEC EDGAR

  private secClient(): SecClient {
    if (!this.deps.sec) {
      throw new ProviderError("sec_edgar", "not_configured", "SEC_EDGAR_USER_AGENT is not set, so SEC filings cannot be read.");
    }
    return this.deps.sec;
  }

  private sec<T>(job: string, key: unknown, run: (sec: SecClient) => Promise<T>): Promise<Fetched<T>> {
    return this.withFallback(job, "search", cacheKey("sec", key), TTL.sec, [
      { provider: "sec_edgar", run: async () => ({ value: await run(this.secClient()), credits: 0 }) },
    ]);
  }

  secCompany(ticker: string): Promise<Fetched<CompanyRef>> {
    return this.sec("SEC company lookup", ["ticker", ticker.toUpperCase()], (s) => s.lookupTicker(ticker));
  }

  secFilings(cik: string, forms?: string[], limit = 10): Promise<Fetched<FilingRef[]>> {
    return this.sec("SEC filings list", ["filings", cik, forms, limit], (s) => s.listFilings(cik, forms, limit));
  }

  secPressReleases(filing: FilingRef): Promise<Fetched<string[]>> {
    return this.sec("SEC filing documents", ["exhibits", filing.accessionNumber], (s) => s.findPressReleases(filing));
  }

  secDocument(url: string): Promise<Fetched<PageContent>> {
    return this.sec("SEC document", ["document", url], (s) => s.readDocument(url));
  }

  secRevenue(cik: string): Promise<Fetched<ReportedFigure[]>> {
    return this.sec("SEC reported revenue", ["revenue", cik], (s) => s.reportedRevenue(cik));
  }

  // ------------------------------------------------------------- shared

  private async withFallback<T>(
    job: string,
    kind: UsageKind,
    key: string,
    ttlMs: number,
    attempts: Attempt<T>[],
  ): Promise<Fetched<T>> {
    const { recorder, cache, runId } = this.deps;
    const step = job.replace(/\s+/g, "_");

    const off = (provider: ProviderName) => {
      const tool = toolOf(provider);
      return tool !== null && (this.deps.disabled ?? []).includes(tool);
    };

    // A saved result from a tool that is now off is not used: the run asks the tools that are on.
    const hit = await cache.get<{ value: T; fallbacks: Fallback[] }>(key);
    if (hit && !off(hit.provider as ProviderName)) {
      await recorder.save(
        { runId, step, kind, provider: `${hit.provider} (cache)` },
        { credits: 0, costUsd: 0, costSource: "estimated" },
        0,
      );
      return { value: hit.value.value, provider: hit.provider as ProviderName, fallbacks: hit.value.fallbacks, fromCache: true };
    }

    const fallbacks: Fallback[] = [];
    for (const attempt of attempts) {
      if (off(attempt.provider)) {
        fallbacks.push({ provider: attempt.provider, failure: "turned_off", message: "skipped: turned off in Settings" });
        continue;
      }
      const until = outOfCredits.get(attempt.provider);
      if (until && until > Date.now()) {
        fallbacks.push({ provider: attempt.provider, failure: "out_of_credits", message: "skipped: it said it was out of credits less than an hour ago" });
        continue;
      }
      try {
        const { result } = await recorder.track(
          { runId, step, kind, provider: attempt.provider },
          attempt.run,
          ({ credits }) =>
            attempt.provider === "firecrawl" || attempt.provider === "tavily"
              ? { credits, costSource: "unknown" } // billed in the service's credits, not USD
              : { credits: 0, costUsd: 0, costSource: "estimated" }, // free source
        );
        await cache.set(key, attempt.provider, { value: result.value, fallbacks }, ttlMs);
        return { value: result.value, provider: attempt.provider, fallbacks, fromCache: false };
      } catch (error) {
        const failure: Fallback =
          error instanceof ProviderError
            ? { provider: error.provider, failure: error.failure, message: error.message }
            : { provider: attempt.provider, failure: "unavailable", message: error instanceof Error ? error.message : String(error) };
        fallbacks.push(failure);
        if (failure.failure === "out_of_credits") outOfCredits.set(attempt.provider, Date.now() + OUT_OF_CREDITS_PAUSE_MS);
        // A blocked address is blocked for every tool; trying the next one would not help.
        if (failure.failure === "blocked") break;
      }
    }
    throw new AllProvidersFailedError(job, fallbacks);
  }
}
