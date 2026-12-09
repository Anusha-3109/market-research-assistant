import { interrupt } from "@langchain/langgraph";
import { traceable } from "langsmith/traceable";
import { z } from "zod";
import type { ModelCaller } from "@/backend/agent/model";
import { LimitReachedError, type RunBudget, type RunLimits, type RunSpend } from "@/backend/agent/budget";
import type { EvidenceSnapshot } from "@/backend/agent/evidence";
import { system } from "@/backend/agent/prompts";
import { countryNameIn } from "@/backend/agent/countries";
import { localeOf, type Language } from "@/backend/i18n/languages";
import { translate } from "@/backend/i18n/translate";
import { checkOutput, factsWithNumbers, unsupportedAnalysisNumbers } from "@/backend/agent/validate-output";
import { checkReport, collectItems, type Issue } from "@/backend/report/check";
import type { Report } from "@/backend/report/schema";
import type { ReportStore } from "@/backend/report/store";
import type { Fetched } from "@/backend/sources/tools";
import type { CompanyRef, FilingHit, FilingRef, ReportedFigure } from "@/backend/sources/sec";
import type { PageContent, SearchResult } from "@/backend/sources/types";
import type { CordisProject } from "@/backend/sources/cordis";
import type { PageLink, PageOffer } from "@/backend/sources/free";

/** What the workflows need from the source layer (SourceTools provides it). */
export interface Sources {
  search(query: string, opts: { kind: "web" | "news"; limit?: number; country?: string }): Promise<Fetched<SearchResult[]>>;
  readPage(url: string, opts?: { preferDirect?: boolean }): Promise<Fetched<PageContent>>;
  /** The links in a page's own HTML, footer included. Optional: without it, legal-notice addresses are guessed. */
  pageLinks?(url: string): Promise<Fetched<PageLink[]>>;
  /** The prices a page's HTML states for search engines. Optional: without it, only the page's text is read for prices. */
  pageOffers?(url: string): Promise<Fetched<PageOffer[]>>;
  secCompany(ticker: string): Promise<Fetched<CompanyRef>>;
  secFilings(cik: string, forms?: string[], limit?: number): Promise<Fetched<FilingRef[]>>;
  secPressReleases(filing: FilingRef): Promise<Fetched<string[]>>;
  secDocument(url: string): Promise<Fetched<PageContent>>;
  secRevenue(cik: string): Promise<Fetched<ReportedFigure[]>>;
  /** Other companies' filings that contain a phrase (SEC full-text search). Optional: without it, no such filings are looked for. */
  secSearchFilings?(phrase: string, forms: string[], since: string): Promise<Fetched<FilingHit[]>>;
  /** One section of a filing, read from its whole text (null when it has no such section). */
  secSection?(url: string, heading: string): Promise<Fetched<PageContent | null>>;
  /** EU-funded projects an organisation took part in (CORDIS; free). */
  cordisProjectsOf?(legalName: string, limit?: number): Promise<Fetched<CordisProject[]>>;
  /** One EU project with its organisations and what each received. */
  cordisProject?(id: string): Promise<Fetched<CordisProject>>;
}

/**
 * Records a source call as a "tool" step in the LangSmith trace (when tracing is
 * on), next to the model calls LangChain records itself. Without tracing it
 * only runs the call.
 */
function asTool<A extends unknown[], R>(name: string, call: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return traceable(call, { name, run_type: "tool" }) as unknown as (...args: A) => Promise<R>;
}

/**
 * Wraps the sources so every search and page read is checked against the
 * run's limits first, and every source call appears in the trace.
 */
export class BudgetedSources implements Sources {
  constructor(
    private readonly inner: Sources,
    private readonly budget: RunBudget,
  ) {}
  search = asTool("search", async (query: string, opts: { kind: "web" | "news"; limit?: number; country?: string }) => {
    await this.budget.check("search");
    return this.inner.search(query, opts);
  });
  readPage = asTool("read_page", async (url: string, opts?: { preferDirect?: boolean }) => {
    await this.budget.check("page_read");
    return this.inner.readPage(url, opts);
  });
  pageLinks = asTool("page_links", async (url: string) => {
    if (!this.inner.pageLinks) throw new Error("page links are not available");
    await this.budget.check("page_read");
    return this.inner.pageLinks(url);
  });
  pageOffers = asTool("page_offers", async (url: string) => {
    if (!this.inner.pageOffers) throw new Error("page price data is not available");
    await this.budget.check("page_read");
    return this.inner.pageOffers(url);
  });
  secCompany = asTool("sec_company", (ticker: string) => this.inner.secCompany(ticker));
  secFilings = asTool("sec_filings", (cik: string, forms?: string[], limit?: number) => this.inner.secFilings(cik, forms, limit));
  secPressReleases = asTool("sec_press_releases", (filing: FilingRef) => this.inner.secPressReleases(filing));
  secDocument = asTool("sec_document", (url: string) => this.inner.secDocument(url));
  secRevenue = asTool("sec_revenue", (cik: string) => this.inner.secRevenue(cik));
  secSearchFilings = asTool("sec_search_filings", (phrase: string, forms: string[], since: string) => {
    if (!this.inner.secSearchFilings) throw new Error("filing search is not available");
    return this.inner.secSearchFilings(phrase, forms, since);
  });
  secSection = asTool("sec_section", (url: string, heading: string) => {
    if (!this.inner.secSection) throw new Error("filing sections are not available");
    return this.inner.secSection(url, heading);
  });
  // CORDIS is free and fast, so it does not use the run's paid search limit; the EU step has its own small limits (eu-funding.ts).
  cordisProjectsOf = asTool("cordis_projects_of", (legalName: string, limit?: number) => {
    if (!this.inner.cordisProjectsOf) throw new Error("EU project search is not available");
    return this.inner.cordisProjectsOf(legalName, limit);
  });
  cordisProject = asTool("cordis_project", (id: string) => {
    if (!this.inner.cordisProject) throw new Error("EU projects are not available");
    return this.inner.cordisProject(id);
  });
}

export interface AgentDeps {
  runId: string;
  sources: Sources;
  model: ModelCaller;
  store: ReportStore;
  now?: () => Date;
  /** The language the report is written in (English when not given). */
  language?: Language;
  /** What the run has used so far and its limits, for optional extra work (more candidates). Without it, no extra work is done. */
  budget?: { spend(): Promise<RunSpend>; readonly limits: RunLimits };
  /** Notes when each workflow step starts, for the run's step flow (flow.ts). Without it, nothing is noted. */
  stages?: { enter(stage: string): Promise<void> };
}

/**
 * The report's title in its language: "AI meeting assistant in Germany",
 * "AI meeting assistant – Allemagne". A known country is named in that language.
 */
export function reportTitle(language: Language, subject: string, place: string, isCountry = false): string {
  const name = isCountry && language !== "en" ? countryNameIn(place, localeOf(language)) : place;
  return translate(language, "report.titleIn", { subject, place: name });
}

/** Fields every workflow state has. */
export interface CommonState {
  evidence: EvidenceSnapshot;
  /** Set when a run limit stopped the research; later research steps are skipped. */
  limitHit: string | null;
  /** Items removed by the final check, in plain words. */
  removed: string[];
  draft: Report | null;
  cancelled: boolean;
  saved: boolean;
}

/**
 * Runs a research step unless a limit has already been reached. When a limit
 * is reached inside the step, the step ends and the run goes on to the final
 * check with what it has, instead of failing.
 */
/** A workflow step that notes when it starts (also again when it continues after a pause), then runs. */
export function staged<S>(deps: AgentDeps, stage: string, step: (state: S) => Promise<Partial<S>>): (state: S) => Promise<Partial<S>> {
  return async (state) => {
    await deps.stages?.enter(stage);
    return step(state);
  };
}

export function guarded<S extends CommonState>(step: (state: S) => Promise<Partial<S>>): (state: S) => Promise<Partial<S>> {
  return async (state) => {
    if (state.limitHit || state.cancelled) return {};
    try {
      return await step(state);
    } catch (error) {
      if (error instanceof LimitReachedError) return { limitHit: error.message } as Partial<S>;
      throw error;
    }
  };
}

// ------------------------------------------------- the final check

function pathParts(path: string): (string | number)[] {
  return path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter((p) => p !== "")
    .map((p) => (/^\d+$/.test(p) ? Number(p) : p));
}

/** Removes the list entry an issue points at (the deepest list index in its path). */
function removeAt(report: Record<string, unknown>, path: string): string | null {
  const parts = pathParts(path);
  const lastIndex = parts
    .map((p, i) => (typeof p === "number" ? i : -1))
    .filter((i) => i >= 0)
    .pop();
  if (lastIndex === undefined) return null;
  let container: unknown = report;
  for (const key of parts.slice(0, lastIndex)) container = (container as Record<string | number, unknown>)?.[key];
  if (!Array.isArray(container)) return null;
  const index = parts[lastIndex] as number;
  const [removed] = container.splice(index, 1);
  const r = removed as Record<string, unknown> | undefined;
  return String(r?.claim ?? r?.text ?? r?.name ?? r?.company ?? r?.plan ?? r?.label ?? r?.customerDescription ?? "an item");
}

const normalise = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

const relinkSchema = z.object({
  links: z.array(z.object({ id: z.string(), basedOn: z.array(z.string()) })),
});

/**
 * Fixes what can be fixed before anything is removed:
 *
 * - a customer name its quote does not contain is taken out by code, and the
 *   win is kept as an unnamed customer (never a guessed name);
 * - analysis that rests on no existing fact is shown to the model once, with
 *   the list of facts, to name the facts it rests on.
 *
 * Returns the repaired draft and a plain-words note for each change.
 * checkAndRepair then removes whatever still breaks a rule.
 */
export async function repairBeforeRemoval(draft: Report, model: ModelCaller): Promise<{ report: Report; fixed: string[] }> {
  const report = structuredClone(draft) as Report;
  const fixed: string[] = [];

  if (report.mode === "deep_dive") {
    for (const win of report.body.customerWins) {
      if (win.customerName && !normalise(win.fact.quote).includes(normalise(win.customerName))) {
        fixed.push(`Customer "${win.customerName}" is not named in its quote, so the name was taken out and the win kept as unnamed.`);
        if (normalise(win.customerDescription) === normalise(win.customerName)) {
          win.customerDescription = "A customer (the source does not name it)";
        }
        win.customerName = null;
      }
    }
  }

  const items = collectItems(report.body);
  const known = new Map(items.filter((x) => x.item.kind !== "analysis").map((x) => [x.item.id, x.item]));
  const orphans = items
    .map((x) => x.item)
    .filter((item): item is Extract<typeof item, { kind: "analysis" }> => item.kind === "analysis")
    .filter((a) => a.basedOn.filter((id) => known.has(id)).length === 0);

  if (orphans.length > 0 && known.size > 0) {
    const facts = [...known.values()].map((f) => `${f.id}: ${"claim" in f ? f.claim : ""}`).join("\n");
    const answer = await model.structured(
      "repair_analysis",
      relinkSchema,
      system(
        "Each analysis point below must name the facts it rests on. For each point, give the IDs of the facts from the list that support it. " +
          "If no fact in the list supports it, return an empty list for that point; it will then be removed.",
      ),
      `Facts:\n${facts}\n\nAnalysis points:\n${orphans.map((a) => `${a.id}: ${a.text}`).join("\n")}`,
    );
    for (const a of orphans) {
      const link = answer.links.find((l) => l.id === a.id);
      const ids = (link?.basedOn ?? []).filter((id) => known.has(id));
      if (ids.length > 0) {
        a.basedOn = ids;
        fixed.push(`Analysis "${a.text.slice(0, 80)}" was linked to the facts it rests on (${ids.join(", ")}).`);
      }
    }
  }
  // An analysis point quoting a figure its facts do not contain: link the facts that do, if any.
  for (const { item } of collectItems(report.body)) {
    if (item.kind !== "analysis") continue;
    const missing = unsupportedAnalysisNumbers(item, report);
    if (missing.length === 0) continue;
    const ids = factsWithNumbers(missing, report);
    if (ids.length > 0) {
      item.basedOn = [...new Set([...item.basedOn, ...ids])];
      fixed.push(`Analysis "${item.text.slice(0, 80)}" mentions ${missing.join(", ")}; the facts stating it (${ids.join(", ")}) were added.`);
    }
  }
  return { report, fixed };
}

/**
 * Checks the draft and repairs what code can repair: references to missing
 * facts are dropped from analysis items, and entries that still break a rule
 * are removed and listed. Returns a report that passes the checker.
 */
export function checkAndRepair(draft: Report): { report: Report; removed: string[] } {
  const report = structuredClone(draft) as Report;
  const removed: string[] = [];

  // Output checks first: what may not be shown at all (Step 5, validate-output.ts).
  const output = checkOutput(report, report.createdAt.slice(0, 10));
  removed.push(...output.cleaned);
  for (const problem of [...output.remove].sort((a, b) => b.path.localeCompare(a.path, undefined, { numeric: true }))) {
    if (removeAt(report as unknown as Record<string, unknown>, problem.path)) removed.push(problem.message);
  }

  for (let round = 0; round < 10; round++) {
    // Analysis may only rest on facts and derived values that exist.
    const known = new Set(
      collectItems(report.body)
        .filter((x) => x.item.kind !== "analysis")
        .map((x) => x.item.id),
    );
    for (const { item } of collectItems(report.body)) {
      if (item.kind === "analysis") item.basedOn = item.basedOn.filter((id) => known.has(id));
      if (item.kind === "derived") item.inputs = item.inputs.filter((id) => known.has(id));
    }
    // Analysis that still quotes a figure none of its facts contains is removed.
    const unsupported = collectItems(report.body)
      .filter((x) => x.item.kind === "analysis" && unsupportedAnalysisNumbers(x.item, report).length > 0)
      .sort((a, b) => b.path.localeCompare(a.path, undefined, { numeric: true }));
    for (const { item, path } of unsupported) {
      const numbers = item.kind === "analysis" ? unsupportedAnalysisNumbers(item, report) : [];
      if (removeAt(report as unknown as Record<string, unknown>, path)) {
        removed.push(`"${("text" in item ? item.text : "").slice(0, 80)}" (it mentions ${numbers.join(", ")}, which none of its facts states)`);
      }
    }
    // Sources no fact cites are left out.
    const cited = new Set(collectItems(report.body).flatMap((x) => (x.item.kind === "fact" ? x.item.sourceIds : [])));
    report.sources = report.sources.filter((s) => cited.has(s.id));

    const result = checkReport(report);
    if (result.ok) return { report: result.report, removed };
    const issues: Issue[] = result.issues;
    // Remove from the end so earlier indexes stay valid.
    const sorted = [...issues].sort((a, b) => b.path.localeCompare(a.path, undefined, { numeric: true }));
    let changed = false;
    for (const issue of sorted) {
      const what = removeAt(report as unknown as Record<string, unknown>, issue.path);
      if (what) {
        removed.push(`${what} (${issue.message})`);
        changed = true;
      }
    }
    if (!changed) throw new Error(`The report could not be repaired: ${issues.map((i) => i.message).join("; ")}`);
  }
  throw new Error("The report could not be repaired after 10 rounds.");
}

// ------------------------------------------------ approval to save

export interface SaveRequest {
  kind: "save";
  title: string;
  counts: Record<string, number>;
  removed: string[];
  dropped: string[];
  limitHit: string | null;
}

export interface SaveDecision {
  save: boolean;
  title?: string;
}

/** Pauses for the user's approval, then saves (or not). */
export function saveNode<S extends CommonState>(deps: AgentDeps, counts: (report: Report) => Record<string, number>) {
  return async (state: S): Promise<Partial<S>> => {
    if (state.cancelled || !state.draft) return {};
    const decision = interrupt<SaveRequest, SaveDecision>({
      kind: "save",
      title: state.draft.title,
      counts: counts(state.draft),
      removed: [...new Set(state.removed)],
      dropped: [...new Set(state.evidence.dropped)], // the same note can come from two addresses of one company
      limitHit: state.limitHit,
    });
    if (!decision?.save) return { saved: false } as Partial<S>;
    const title = decision.title?.trim() || state.draft.title;
    const report = { ...state.draft, title };
    await deps.store.saveReport(report);
    return { saved: true, draft: report } as Partial<S>;
  };
}
