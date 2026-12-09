import type { z } from "zod";
import type { Sources } from "@/backend/agent/common";
import type { ModelCaller } from "@/backend/agent/model";
import { extractSection, type CompanyRef, type FilingHit, type FilingRef, type ReportedFigure } from "@/backend/sources/sec";
import type { Fetched } from "@/backend/sources/tools";
import type { CordisProject } from "@/backend/sources/cordis";
import type { PageOffer } from "@/backend/sources/free";
import type { PageContent, SearchResult } from "@/backend/sources/types";
import type { UsageRecorder } from "@/backend/usage/recorder";

/**
 * Test doubles for the workflows: a model that gives scripted answers per
 * step, and sources that answer from in-memory data while recording usage
 * rows like the real ones (so run limits work in tests).
 */

export type Script = Record<string, (user: string, call: number) => unknown>;

export class ScriptedModel implements ModelCaller {
  readonly calls: { step: string; system: string; user: string }[] = [];
  constructor(
    private readonly script: Script,
    private readonly recorder?: UsageRecorder,
    private readonly runId?: string,
    private readonly beforeCall?: () => Promise<void>,
  ) {}

  async structured<S extends z.ZodType>(step: string, schema: S, system: string, user: string): Promise<z.infer<S>> {
    await this.beforeCall?.();
    const answer = this.script[step];
    if (!answer) throw new Error(`No scripted answer for step "${step}"`);
    const count = this.calls.filter((c) => c.step === step).length;
    this.calls.push({ step, system, user });
    if (this.recorder && this.runId) {
      await this.recorder.save(
        { runId: this.runId, step, kind: "model", provider: "fake" },
        { inputTokens: 10, outputTokens: 5, costUsd: 0.001, costSource: "reported" },
        5,
      );
    }
    return schema.parse(answer(user, count));
  }
}

const fetched = <T>(value: T, provider: Fetched<T>["provider"] = "firecrawl"): Fetched<T> => ({
  value,
  provider,
  fallbacks: [],
  fromCache: false,
});

export interface FakeData {
  searches?: Record<string, SearchResult[]>;
  pages?: Record<string, { title: string; text: string; finalUrl?: string }>;
  /** Links in a page's own HTML (footer included). Without it, pageLinks fails like a page that cannot be downloaded. */
  links?: Record<string, { label: string; url: string }[]>;
  /** Prices in a page's HTML for search engines. Without it, pageOffers fails like a page without such data. */
  offers?: Record<string, PageOffer[]>;
  company?: CompanyRef;
  filings?: FilingRef[];
  pressReleases?: Record<string, string[]>;
  documents?: Record<string, { title: string; text: string }>;
  revenue?: ReportedFigure[];
  /** SEC full-text search results by phrase (the phrase as searched, quotes included). */
  filingSearch?: Record<string, FilingHit[]>;
  /** EU projects (CORDIS), found by the start of an organisation's legal name. Without it, no EU project is found. */
  cordis?: CordisProject[];
}

export class FakeSources implements Sources {
  readonly searched: string[] = [];
  /** The country each search asked results for (null: none), in the order of `searched`. */
  readonly searchCountries: (string | null)[] = [];
  readonly read: string[] = [];
  constructor(
    private readonly data: FakeData,
    private readonly recorder: UsageRecorder,
    private readonly runId: string,
  ) {}

  private async record(step: string, kind: "search" | "page_read", provider = "firecrawl") {
    await this.recorder.save({ runId: this.runId, step, kind, provider }, { credits: 1, costSource: "unknown" }, 5);
  }

  async search(query: string, opts?: { kind?: "web" | "news"; country?: string }) {
    this.searched.push(query);
    this.searchCountries.push(opts?.country ?? null);
    await this.record(`${opts?.kind ?? "web"}_search`, "search"); // the same step names as the real sources
    const key = Object.keys(this.data.searches ?? {}).find((k) => query.toLowerCase().includes(k.toLowerCase()));
    return fetched(key !== undefined ? this.data.searches![key] : []); // "" is a valid key: it matches every query
  }

  async readPage(url: string) {
    this.read.push(url);
    await this.record("page_reading", "page_read");
    const page = this.data.pages?.[url];
    if (!page) throw new Error(`Page not available: ${url}`);
    return fetched<PageContent>({ url, finalUrl: page.finalUrl ?? url, title: page.title, text: page.text, truncated: false });
  }

  async pageLinks(url: string) {
    this.read.push(`links:${url}`);
    await this.record("page_reading", "page_read", "plain_reader");
    const links = this.data.links?.[url];
    if (!links) throw new Error(`Links not available: ${url}`);
    return fetched(links, "plain_reader");
  }

  async pageOffers(url: string) {
    this.read.push(`offers:${url}`);
    await this.record("page_reading", "page_read", "plain_reader");
    const offers = this.data.offers?.[url];
    if (!offers) throw new Error(`No price data: ${url}`);
    return fetched(offers, "plain_reader");
  }

  async secCompany() {
    if (!this.data.company) throw new Error("no company");
    return fetched(this.data.company, "sec_edgar");
  }

  async secFilings(_cik: string, forms?: string[], limit = 10) {
    return fetched((this.data.filings ?? []).filter((f) => !forms || forms.includes(f.form)).slice(0, limit), "sec_edgar");
  }

  async secPressReleases(filing: FilingRef) {
    return fetched(this.data.pressReleases?.[filing.accessionNumber] ?? [], "sec_edgar");
  }

  async secDocument(url: string) {
    const doc = this.data.documents?.[url];
    if (!doc) throw new Error(`Document not available: ${url}`);
    return fetched<PageContent>({ url, finalUrl: url, title: doc.title, text: doc.text, truncated: false }, "sec_edgar");
  }

  async secRevenue() {
    return fetched(this.data.revenue ?? [], "sec_edgar");
  }

  async cordisProjectsOf(name: string) {
    await this.record("CORDIS_organisation_search", "search", "cordis");
    const hits = (this.data.cordis ?? []).filter((p) => p.organisations.some((o) => o.legalName.toLowerCase().startsWith(name.toLowerCase())));
    return fetched(hits.map((p) => ({ ...p, organisations: [] })), "cordis");
  }

  async cordisProject(id: string) {
    const project = (this.data.cordis ?? []).find((p) => p.id === id);
    if (!project) throw new Error(`no CORDIS project ${id}`);
    return fetched(project, "cordis");
  }

  async secSearchFilings(phrase: string) {
    return fetched(this.data.filingSearch?.[phrase] ?? [], "sec_edgar");
  }

  async secSection(url: string, heading: string) {
    const doc = this.data.documents?.[url];
    if (!doc) throw new Error(`Document not available: ${url}`);
    const text = extractSection(doc.text, heading);
    return fetched<PageContent | null>(text ? { url, finalUrl: url, title: doc.title, text, truncated: false } : null, "sec_edgar");
  }
}
