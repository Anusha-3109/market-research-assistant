import type { FetchImpl } from "@/backend/net/safe-fetch";
import { toolOf, type ToolName } from "@/backend/sources/switches";
import { cacheKey, FetchCache, TTL } from "@/backend/sources/cache";
import type { FirecrawlClient } from "@/backend/sources/firecrawl";
import { duckDuckGoSearch, googleNewsSearch, pageOffers, plainRead, siteLinks, waybackRead, wikipediaLookup, type CompanyBasics, type PageLink, type PageOffer } from "@/backend/sources/free";
import type { CompanyRef, FilingHit, FilingRef, ReportedFigure, SecClient } from "@/backend/sources/sec";
import type { CordisClient, CordisProject } from "@/backend/sources/cordis";
import type { SerperClient } from "@/backend/sources/serper";
import type { TavilyClient } from "@/backend/sources/tavily";
import {
  PROVIDER_LABEL,
  ProviderError,
  type PageContent,
  type ProviderFailure,
  type ProviderName,
  type SearchResult,
} from "@/backend/sources/types";
import type { UsageRecorder } from "@/backend/usage/recorder";
import type { DetailUnit, UsageKind } from "@/backend/usage/types";

/**
 * The one entry point the workflows use to fetch information. For each job
 * it tries the main tool, then the free backup; it reuses recent results from
 * the cache; and it records every attempt (also failed ones) in the usage log.
 */

/** A service that says it is out of credits is skipped for an hour instead of being asked again on every call. */
const OUT_OF_CREDITS_PAUSE_MS = 60 * 60 * 1000;
const outOfCredits = new Map<ProviderName, number>();
/** A service that says it has had too many requests (Firecrawl's free plan allows a few per minute) is skipped for a minute. */
export const RATE_LIMIT_PAUSE_MS = 60 * 1000;
const rateLimited = new Map<ProviderName, number>();
/** Tools billed in their own credits; they always have a backup, so they are paused when busy. */
const PAID_TOOLS = new Set<ProviderName>(["firecrawl", "serper", "tavily"]);
const PAUSED_WHEN_BUSY = PAID_TOOLS;

/** For tests: forget which services were out of credits or busy. */
export function resetOutOfCredits(): void {
  outOfCredits.clear();
  rateLimited.clear();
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

/** What a call was for and how to count what came back, for the Usage panel. */
interface CallDetail<T> {
  target: string;
  count?: (value: T) => { count: number; unit: DetailUnit };
}

const results = (value: unknown[]) => ({ count: value.length, unit: "results" as const });
const items = (value: unknown[]) => ({ count: value.length, unit: "items" as const });
const characters = (value: PageContent) => ({ count: value.text.length, unit: "characters" as const });

export interface SourceToolsDeps {
  runId: string;
  recorder: UsageRecorder;
  cache: FetchCache;
  firecrawl: FirecrawlClient | null;
  /** Second service with free monthly credits, tried when Firecrawl fails. */
  tavily?: TavilyClient | null;
  /** Google results (search only), tried after Firecrawl and before Tavily. */
  serper?: SerperClient | null;
  sec: SecClient | null;
  /** EU research projects (free, no key). Without it, the CORDIS tools say so when called. */
  cordis?: CordisClient | null;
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
  /** Per site: whether its main page answers a plain download (see directRead). */
  private readonly answersPlainly = new Map<string, Promise<boolean>>();

  constructor(private readonly deps: SourceToolsDeps) {}

  /**
   * The free direct download. Some sites answer 404 to every automated visitor,
   * also for pages that exist; Firecrawl and Tavily read them like a browser.
   * So a 404 here counts as "does not exist" only when the site's main page
   * answers a plain download (one free request per site and run). Otherwise
   * the error is passed on as "unavailable", and the next tool is asked.
   */
  private async directRead(url: string): Promise<PageContent> {
    try {
      return await plainRead(url, this.deps.fetchImpl);
    } catch (error) {
      if (!(error instanceof ProviderError) || error.failure !== "not_found") throw error;
      const origin = new URL(url).origin;
      if (url.replace(/\/$/, "") === origin) throw error; // the main page itself is missing
      let check = this.answersPlainly.get(origin);
      if (!check) {
        const { recorder, runId } = this.deps;
        check = recorder.track(
          { runId, step: "page_reading", kind: "page_read", provider: "plain_reader", target: origin },
          () => plainRead(origin, this.deps.fetchImpl),
          (page) => ({ credits: 0, costUsd: 0, costSource: "estimated", count: page.text.length, unit: "characters" }),
        ).then(
          () => true,
          // A main page that is too large or has no readable text was still sent to a plain
          // download (Prime Video's is over 2 MB); only an error answer or no answer counts against the site.
          (failure) => failure instanceof ProviderError && (failure.failure === "blocked" || failure.failure === "no_results"),
        );
        this.answersPlainly.set(origin, check);
      }
      if (await check) throw error;
      throw new ProviderError("plain_reader", "unavailable", "HTTP 404, and the site's main page did not answer a plain download either, so it may turn automated visitors away");
    }
  }

  async search(query: string, opts: SearchOptions): Promise<Fetched<SearchResult[]>> {
    const { firecrawl, tavily, serper, fetchImpl } = this.deps;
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
    const viaSerper: Attempt<SearchResult[]> | null = serper
      ? {
          provider: "serper",
          run: async () => {
            const { results, cost } = await serper.search(query, { kind: opts.kind, limit, country: opts.country });
            if (results.length === 0) throw new ProviderError("serper", "no_results", "no results");
            return { value: results, credits: cost.credits };
          },
        }
      : null;
    if (opts.kind === "news") {
      // News: Firecrawl, then Google News (free, no credits), then Serper, then Tavily.
      attempts.push({
        provider: "google_news",
        run: async () => ({ value: await googleNewsSearch(query, { limit, country: opts.country }, fetchImpl), credits: 0 }),
      });
      if (viaSerper) attempts.push(viaSerper);
      if (viaTavily) attempts.push(viaTavily);
    } else {
      // Web: Firecrawl, then Serper, then Tavily, then DuckDuckGo (best effort).
      if (viaSerper) attempts.push(viaSerper);
      if (viaTavily) attempts.push(viaTavily);
      attempts.push({
        provider: "duckduckgo",
        run: async () => ({ value: await duckDuckGoSearch(query, { limit }, fetchImpl), credits: 0 }),
      });
    }
    return this.withFallback(`${opts.kind} search`, "search", cacheKey("search", { query, ...opts, limit }), TTL.search, attempts, { target: query, count: results });
  }

  /**
   * Reads a page. `preferDirect` tries the free direct download first: for addresses
   * that may not exist (a guessed /impressum), so a missing page costs no credits.
   */
  async readPage(url: string, opts: { preferDirect?: boolean } = {}): Promise<Fetched<PageContent>> {
    const { firecrawl, tavily } = this.deps;
    const attempts: Attempt<PageContent>[] = [];
    const direct: Attempt<PageContent> = { provider: "plain_reader", run: async () => ({ value: await this.directRead(url), credits: 0 }) };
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
    // Last: a saved copy in the Internet Archive, for pages that turn every tool away.
    attempts.push({ provider: "wayback", run: async () => ({ value: await waybackRead(url, this.deps.fetchImpl), credits: 0 }) });
    return this.withFallback("page reading", "page_read", cacheKey("page", url), TTL.page, attempts, { target: url, count: characters });
  }

  /** The prices a page's own HTML states for search engines (free direct download only). */
  async pageOffers(url: string): Promise<Fetched<PageOffer[]>> {
    return this.withFallback("page reading", "page_read", cacheKey("offers", url), TTL.page, [
      { provider: "plain_reader", run: async () => ({ value: await pageOffers(url, this.deps.fetchImpl), credits: 0 }) },
    ], { target: url, count: items });
  }

  /** The links in a page's own HTML, footer included (free direct download only). */
  async pageLinks(url: string): Promise<Fetched<PageLink[]>> {
    return this.withFallback("page reading", "page_read", cacheKey("links", url), TTL.page, [
      { provider: "plain_reader", run: async () => ({ value: await siteLinks(url, this.deps.fetchImpl), credits: 0 }) },
    ], { target: url, count: items });
  }

  async companyBasics(name: string): Promise<Fetched<CompanyBasics>> {
    return this.withFallback("company basics", "search", cacheKey("wikipedia", name), TTL.page, [
      { provider: "wikipedia", run: async () => ({ value: await wikipediaLookup(name, this.deps.fetchImpl), credits: 0 }) },
    ], { target: name });
  }

  // ------------------------------------------------------------ SEC EDGAR

  private secClient(): SecClient {
    if (!this.deps.sec) {
      throw new ProviderError("sec_edgar", "not_configured", "SEC_EDGAR_USER_AGENT is not set, so SEC filings cannot be read.");
    }
    return this.deps.sec;
  }

  private sec<T>(job: string, key: unknown, run: (sec: SecClient) => Promise<T>, detail: CallDetail<T>): Promise<Fetched<T>> {
    return this.withFallback(job, "search", cacheKey("sec", key), TTL.sec, [
      { provider: "sec_edgar", run: async () => ({ value: await run(this.secClient()), credits: 0 }) },
    ], detail);
  }

  secCompany(ticker: string): Promise<Fetched<CompanyRef>> {
    return this.sec("SEC company lookup", ["ticker", ticker.toUpperCase()], (s) => s.lookupTicker(ticker), { target: ticker.toUpperCase() });
  }

  secFilings(cik: string, forms?: string[], limit = 10): Promise<Fetched<FilingRef[]>> {
    return this.sec("SEC filings list", ["filings", cik, forms, limit], (s) => s.listFilings(cik, forms, limit), {
      target: `CIK ${cik}${forms?.length ? ` · ${forms.join(", ")}` : ""}`,
      count: items,
    });
  }

  secPressReleases(filing: FilingRef): Promise<Fetched<string[]>> {
    return this.sec("SEC filing documents", ["exhibits", filing.accessionNumber], (s) => s.findPressReleases(filing), {
      target: `${filing.form} ${filing.accessionNumber}`,
      count: items,
    });
  }

  secDocument(url: string): Promise<Fetched<PageContent>> {
    return this.sec("SEC document", ["document", url], (s) => s.readDocument(url), { target: url, count: characters });
  }

  secSearchFilings(phrase: string, forms: string[], since: string): Promise<Fetched<FilingHit[]>> {
    return this.sec("SEC full-text search", ["fts", phrase, forms, since], (s) => s.searchFilings(phrase, forms, since), {
      target: `${phrase} · ${forms.join(", ")}`,
      count: items,
    });
  }

  secSection(url: string, heading: string): Promise<Fetched<PageContent | null>> {
    return this.sec("SEC document", ["section-v2", url, heading] /* v2: reads on across page breaks */, (s) => s.readSection(url, heading), {
      target: `${url} · ${heading}`,
      count: (v) => (v ? characters(v) : { count: 0, unit: "characters" }),
    });
  }

  secRevenue(cik: string): Promise<Fetched<ReportedFigure[]>> {
    return this.sec("SEC reported revenue", ["revenue", cik], (s) => s.reportedRevenue(cik), { target: `CIK ${cik}`, count: items });
  }

  // ------------------------------------------------------------ CORDIS (EU research projects)

  private cordis<T>(job: string, key: unknown, run: (c: CordisClient) => Promise<T>, detail: CallDetail<T>): Promise<Fetched<T>> {
    return this.withFallback(job, "search", cacheKey("cordis", key), TTL.cordis, [
      {
        provider: "cordis",
        run: async () => {
          if (!this.deps.cordis) throw new ProviderError("cordis", "not_configured", "The CORDIS client is not set up.");
          return { value: await run(this.deps.cordis), credits: 0 };
        },
      },
    ], detail);
  }

  /** EU-funded projects an organisation took part in, by its legal name. */
  cordisProjectsOf(legalName: string, limit = 10): Promise<Fetched<CordisProject[]>> {
    return this.cordis("CORDIS organisation search", ["org-v2" /* v2: also the short name */, legalName.toLowerCase(), limit], (c) => c.projectsOfOrganisation(legalName, limit), { target: legalName, count: results });
  }

  /** EU-funded projects whose text has every term: candidates, to be confirmed from their own text. */
  cordisProjectsAbout(terms: string[], limit = 10): Promise<Fetched<CordisProject[]>> {
    return this.cordis("CORDIS topic search", ["topic", terms.map((t) => t.toLowerCase()), limit], (c) => c.projectsAbout(terms, limit), { target: terms.join(" · "), count: results });
  }

  /** One EU project with its organisations and what each received. */
  cordisProject(id: string): Promise<Fetched<CordisProject>> {
    return this.cordis("CORDIS project", ["project", id], (c) => c.project(id), {
      target: `project ${id}`,
      count: (p) => ({ count: p.organisations.length, unit: "items" }),
    });
  }

  // ------------------------------------------------------------- shared

  private async withFallback<T>(
    job: string,
    kind: UsageKind,
    key: string,
    ttlMs: number,
    attempts: Attempt<T>[],
    detail?: CallDetail<T>,
  ): Promise<Fetched<T>> {
    const { recorder, cache, runId } = this.deps;
    const step = job.replace(/\s+/g, "_");
    const target = detail?.target;
    const counted = (value: T) => (detail?.count ? detail.count(value) : {});

    const off = (provider: ProviderName) => {
      const tool = toolOf(provider);
      return tool !== null && (this.deps.disabled ?? []).includes(tool);
    };

    // A page that answered "not found" in the last day is not asked for again (by any tool).
    const missingKey = `${key}:missing`;
    if (kind === "page_read") {
      const missing = await cache.get<{ fallbacks: Fallback[] }>(missingKey);
      // Unless the tool that found it missing is now off: then the tools that are on are asked.
      if (missing && !off(missing.provider as ProviderName)) {
        const error = new AllProvidersFailedError(job, missing.value.fallbacks);
        await recorder.save({ runId, step, kind, provider: `${missing.provider} (cache)`, target }, { credits: 0, costUsd: 0, costSource: "estimated" }, 0, error);
        throw error;
      }
    }

    // A saved result from a tool that is now off is not used: the run asks the tools that are on.
    const hit = await cache.get<{ value: T; fallbacks: Fallback[] }>(key);
    if (hit && !off(hit.provider as ProviderName)) {
      await recorder.save(
        { runId, step, kind, provider: `${hit.provider} (cache)`, target },
        { credits: 0, costUsd: 0, costSource: "estimated", ...counted(hit.value.value) },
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
      const busyUntil = rateLimited.get(attempt.provider);
      if (busyUntil && busyUntil > Date.now()) {
        fallbacks.push({ provider: attempt.provider, failure: "rate_limited", message: "skipped: it said it had too many requests less than a minute ago" });
        continue;
      }
      try {
        const { result } = await recorder.track(
          { runId, step, kind, provider: attempt.provider, target },
          attempt.run,
          ({ value, credits }) =>
            PAID_TOOLS.has(attempt.provider)
              ? { credits, costSource: "unknown", ...counted(value) } // billed in the service's credits, not USD
              : { credits: 0, costUsd: 0, costSource: "estimated", ...counted(value) }, // free source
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
        // Only the paid tools, which always have a backup; SEC or Wikipedia have none, so they are asked again.
        if (failure.failure === "rate_limited" && PAUSED_WHEN_BUSY.has(attempt.provider)) rateLimited.set(attempt.provider, Date.now() + RATE_LIMIT_PAUSE_MS);
        // A blocked address is blocked for every tool; trying the next one would not help.
        if (failure.failure === "blocked") break;
        // So is a page that does not exist: remember it for a day and ask no other tool.
        if (failure.failure === "not_found" && kind === "page_read") {
          await cache.set(missingKey, attempt.provider, { fallbacks }, TTL.missing);
          break;
        }
      }
    }
    throw new AllProvidersFailedError(job, fallbacks);
  }
}
