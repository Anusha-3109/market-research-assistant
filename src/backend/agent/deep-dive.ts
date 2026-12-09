import { Annotation, END, interrupt, START, StateGraph, type BaseCheckpointSaver } from "@langchain/langgraph";
import { z } from "zod";
import { euStepAllowed, findEuFunding } from "@/backend/agent/eu-funding";
import { LimitReachedError } from "@/backend/agent/budget";
import { checkAndRepair, guarded, repairBeforeRemoval, reportTitle, saveNode, staged, type AgentDeps, type CommonState } from "@/backend/agent/common";
import { amountInQuote, emptyEvidence, Evidence, type EvidenceSnapshot } from "@/backend/agent/evidence";
import { formatResults, system } from "@/backend/agent/prompts";
import type { DeepDiveReport, Fact, Report } from "@/backend/report/schema";
import { extractSection, type CompanyRef, type ReportedFigure } from "@/backend/sources/sec";
import type { PageContent } from "@/backend/sources/types";
import { wrapUntrusted } from "@/backend/sources/untrusted";

/**
 * Workflow 2, "Incumbent deep-dive": a listed company that leads a market,
 * read from its SEC filings, earnings releases and news. Revenue comes from
 * SEC data; one-off items are kept apart and recurring revenue is worked out
 * by code. Other companies are sorted into competitors, partners, suppliers
 * and customers, and a customer is named only when a source names it.
 */

type Body = DeepDiveReport["body"];
type Relationship = Body["relationships"][number];
type RelationshipType = Relationship["type"];

const QUARTERS = 4;
const RELEASES = 4;
const RELEASE_CHARS = 9_000;

/**
 * The word to search other filings for: the company's distinctive first word
 * ("SOUNDHOUND AI, INC." → "SoundHound" matches case-insensitively), or null when it is too
 * short or too common to mean this company.
 */
export function searchName(name: string): string | null {
  const first = name.trim().split(/[\s,]+/)[0]?.replace(/[^\p{L}\p{N}&.-]/gu, "") ?? "";
  if (first.length < 4 || /^(the|first|american|global|international|united|general|national)$/i.test(first)) return null;
  return first;
}

/** A description in place of a name ("a major Japanese automaker", "an EV maker", "the largest US bank"). */
export function unnamed(company: string): boolean {
  const c = company.trim();
  return /^(a|an)\s/i.test(c) || /^(the|one|several|certain|some)\s/.test(c);
}

/** The sentence of a text that names the word (any case, as a whole word), or null. Taken from the text as it is. */
export function sentenceNaming(text: string, word: string): string | null {
  const re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
  const sentence = text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.trim())
    .find((s) => re.test(s));
  return sentence && sentence.length >= 10 ? sentence : null;
}

export const DeepDiveState = Annotation.Root({
  runId: Annotation<string>,
  input: Annotation<{ company: string; market: string }>,
  company: Annotation<(CompanyRef & { market: string }) | null>({ reducer: (_, b) => b, default: () => null }),
  revenue: Annotation<Body["revenue"]>({ reducer: (_, b) => b, default: () => [] }),
  derived: Annotation<Body["derived"]>({ reducer: (_, b) => b, default: () => [] }),
  relationships: Annotation<Relationship[]>({ reducer: (_, b) => b, default: () => [] }),
  customerWins: Annotation<Body["customerWins"]>({ reducer: (_, b) => b, default: () => [] }),
  events: Annotation<Body["events"]>({ reducer: (_, b) => b, default: () => [] }),
  openings: Annotation<Body["openings"]>({ reducer: (_, b) => b, default: () => ({ smallCompany: [], largeCompanyOnly: [] }) }),
  risks: Annotation<Body["risks"]>({ reducer: (_, b) => b, default: () => [] }),
  euFunding: Annotation<Body["euFunding"] | null>({ reducer: (_, b) => b, default: () => null }),
  toAdd: Annotation<string[]>({ reducer: (_, b) => b, default: () => [] }),
  evidence: Annotation<EvidenceSnapshot>({ reducer: (_, b) => b, default: emptyEvidence }),
  limitHit: Annotation<string | null>({ reducer: (_, b) => b, default: () => null }),
  removed: Annotation<string[]>({ reducer: (_, b) => b, default: () => [] }),
  draft: Annotation<Report | null>({ reducer: (_, b) => b, default: () => null }),
  cancelled: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
  saved: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
});

export type DeepDiveStateType = typeof DeepDiveState.State;
type S = DeepDiveStateType & CommonState;

export interface DeepDiveReviewRequest {
  kind: "review";
  mode: "deep_dive";
  company: string;
  relationships: { index: number; company: string; type: RelationshipType; note: string | null; quote: string; source: string }[];
  customerWins: { customer: string; named: boolean; product: string; quote: string }[];
  limitHit: string | null;
}

export interface DeepDiveReviewDecision {
  action: "approve" | "cancel";
  remove?: number[];
  relabel?: { index: number; type: RelationshipType }[];
  /** Company names to look up and add. */
  add?: string[];
}

/** "Cerence (CRNC)" → "CRNC"; "crnc" → "CRNC"; otherwise null. */
export function tickerFrom(input: string): string | null {
  const inParens = input.match(/\(\s*\$?([A-Za-z.]{1,6})\s*\)/);
  if (inParens) return inParens[1].toUpperCase();
  const bare = input.trim().replace(/^\$/, "");
  return /^[A-Za-z.]{1,6}$/.test(bare) ? bare.toUpperCase() : null;
}

/** The latest quarterly totals (periods of about three months), newest first. */
export function latestQuarters(figures: ReportedFigure[], count = QUARTERS): ReportedFigure[] {
  const days = (f: ReportedFigure) => (f.start ? (Date.parse(f.end) - Date.parse(f.start)) / 86_400_000 : 0);
  const quarterly = figures.filter((f) => days(f) >= 80 && days(f) <= 100);
  const concept = quarterly[0]?.concept;
  const out: ReportedFigure[] = [];
  for (const f of quarterly.filter((q) => q.concept === concept)) {
    if (!out.some((o) => o.end === f.end)) out.push(f);
    if (out.length === count) break;
  }
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

// ------------------------------------------------------- model answers

const relItem = z.object({
  company: z.string().min(1),
  type: z.enum(["competitor", "partner", "supplier", "customer"]),
  note: z.string().nullable(),
  sourceRef: z.string(),
  quote: z.string(),
});

const competitionSchema = z.object({ companies: z.array(relItem).max(15) });

const oneOffSchema = z.object({
  items: z
    .array(
      z.object({
        label: z.string().min(1),
        amountUsdMillions: z.number(),
        quarterEnd: z.string(),
        sourceRef: z.string(),
        quote: z.string(),
      }),
    )
    .max(6),
});

const activitySchema = z.object({
  relationships: z.array(relItem).max(12),
  customerWins: z
    .array(
      z.object({
        customerName: z.string().nullable(),
        customerDescription: z.string().min(1),
        product: z.string().min(1),
        date: z.string().nullable(),
        sourceRef: z.string(),
        quote: z.string(),
      }),
    )
    .max(10),
  events: z
    .array(
      z.object({
        date: z.string(),
        type: z.enum(["customer_win", "partnership", "launch", "financial", "legal", "leadership", "other"]),
        claim: z.string().min(1),
        sourceRef: z.string(),
        quote: z.string(),
      }),
    )
    .max(10),
});

const analysisList = z.array(z.object({ text: z.string().min(1), basedOn: z.array(z.string()) })).max(4);
const openingsSchema = z.object({ smallCompany: analysisList, largeCompanyOnly: analysisList, risks: analysisList });

// ------------------------------------------------------------ the graph

export function buildDeepDiveGraph(deps: AgentDeps, checkpointer?: BaseCheckpointSaver) {
  const now = deps.now ?? (() => new Date());

  const resolve = guarded<S>(async (state) => {
    const ticker = tickerFrom(state.input.company);
    if (!ticker)
      throw new Error(`Enter the company with its stock ticker, for example "Cerence (CRNC)". "${state.input.company}" has none.`);
    const company = (await deps.sources.secCompany(ticker)).value;
    return { company: { ...company, market: state.input.market } };
  });

  /** Reported revenue (SEC XBRL), one-off items from earnings releases, and recurring revenue by code. */
  const revenue = guarded<S>(async (state) => {
    if (!state.company) return {};
    const evidence = new Evidence(state.evidence, now);
    const { cik, name } = state.company;

    const quarters = latestQuarters((await deps.sources.secRevenue(cik)).value);
    const filings = (await deps.sources.secFilings(cik, ["10-Q", "10-K"], 20)).value;
    const totals: Body["revenue"] = quarters.flatMap((q) => {
      const filing = filings.find((f) => f.accessionNumber === q.accessionNumber);
      const sourceId = evidence.addSource(
        {
          url: filing?.url ?? `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-Q`,
          title: `${name} ${q.form} filed ${q.filed} (reported revenue, XBRL data)`,
          text: "",
        },
        {
          type: "sec_filing",
          official: true,
          publishedAt: q.filed,
          sec: { form: q.form === "10-K" ? "10-K" : "10-Q", accessionNumber: q.accessionNumber, fiscalPeriod: `quarter ending ${q.end}` },
        },
      );
      const amount = round1(q.value / 1e6);
      const fact = evidence.fact(
        `Revenue for the quarter ending ${q.end} was $${amount}M`,
        sourceId,
        `${q.concept}: ${q.value} USD for ${q.start} to ${q.end} (accession ${q.accessionNumber})`,
        q.end,
        true, // the quote is written by code from SEC's structured data
      );
      return fact
        ? [{ period: `quarter ending ${q.end}`, label: "Total revenue", type: "unknown" as const, amount, unit: "USD million", fact }]
        : [];
    });

    // Earnings releases: exhibit 99 of recent 8-K filings.
    const releases: { sourceId: string; page: PageContent }[] = [];
    for (const filing of (await deps.sources.secFilings(cik, ["8-K"], 12)).value) {
      if (releases.length >= RELEASES) break;
      const urls = (await deps.sources.secPressReleases(filing)).value;
      if (urls.length === 0) continue;
      const doc = (await deps.sources.secDocument(urls[0])).value;
      if (!/results|quarter|fiscal/i.test(`${doc.title} ${doc.text.slice(0, 1500)}`)) continue;
      const page = { ...doc, title: `${name} earnings release, 8-K filed ${filing.filingDate}`, text: doc.text.slice(0, RELEASE_CHARS) };
      const sourceId = evidence.addSource(page, {
        type: "earnings_release",
        official: true,
        publishedAt: filing.filingDate,
        sec: { form: "8-K", accessionNumber: filing.accessionNumber, fiscalPeriod: null },
      });
      releases.push({ sourceId, page });
    }

    const oneOff: Body["revenue"] = [];
    if (releases.length > 0 && totals.length > 0) {
      const answer = await deps.model.structured(
        "one_off_revenue",
        oneOffSchema,
        system(
          'Find one-off revenue items in these earnings releases: payments that will not repeat, such as a patent license fee, a legal settlement or a one-time contract. Give each a short label in words, e.g. "Patent license payment". ' +
            `Give the amount in USD millions and the quarter it belongs to, choosing quarterEnd from: ${totals.map((t) => t.fact.asOf).join(", ")}. ` +
            "Only items the release itself describes as one-time, non-recurring or a license payment. Quote the sentence.",
        ),
        releases.map((r) => wrapUntrusted(r.sourceId, r.page)).join("\n\n"),
      );
      for (const item of answer.items) {
        if (!totals.some((t) => t.fact.asOf === item.quarterEnd)) continue;
        // The amount is the model's reading: it must be in the quote.
        if (!amountInQuote(item.amountUsdMillions, item.quote)) {
          evidence.note(`"${item.label}": its amount (${item.amountUsdMillions}M) is not in its quote, so it was left out.`);
          continue;
        }
        const fact = evidence.fact(
          `${item.label}: $${round1(item.amountUsdMillions)}M in the quarter ending ${item.quarterEnd}`,
          item.sourceRef,
          item.quote,
          item.quarterEnd,
        );
        if (fact)
          oneOff.push({
            period: `quarter ending ${item.quarterEnd}`,
            label: item.label,
            type: "one_off",
            amount: round1(item.amountUsdMillions),
            unit: "USD million",
            fact,
          });
      }
    }

    // Recurring revenue = total − one-off items, worked out by code.
    const derived = totals.flatMap((t) => {
      const items = oneOff.filter((o) => o.fact.asOf === t.fact.asOf);
      if (items.length === 0) return [];
      const amount = round1(t.amount - items.reduce((sum, o) => sum + o.amount, 0));
      return [
        evidence.derived(
          `Revenue for the quarter ending ${t.fact.asOf} without one-off items`,
          amount,
          "USD million",
          `${t.fact.id} − ${items.map((o) => o.fact.id).join(" − ")} = ${t.amount} − ${items.map((o) => o.amount).join(" − ")}`,
          [t.fact.id, ...items.map((o) => o.fact.id)],
        ),
      ];
    });

    return { revenue: [...totals, ...oneOff], derived, evidence: evidence.snapshot() };
  });

  /**
   * Relationships, customer wins and events, asked for in two calls: one for the
   * earnings releases (S…), one for the news results (R…). The lists are joined;
   * the code that follows checks every item as before (quote on its page, no
   * guessed names, no duplicates).
   */
  const readActivity = async (
    name: string,
    releaseTexts: string[],
    results: { ref: string; title: string; url: string; snippet: string; published: string | null }[],
  ): Promise<z.infer<typeof activitySchema>> => {
    const rules =
      "relationships with other companies (competitor, partner, supplier or customer); customer wins (an automaker or other buyer choosing its product); and dated events. " +
      'A named company that already uses the product and expands, renews or adds to its use ("X increased adoption") is a customer relationship too. ' +
      'Relationships are named companies only: a customer the source does not name ("a major Japanese automaker") goes only under customer wins. ' +
      'For a customer win, set customerName to the customer\'s name exactly as the quote writes it (e.g. "BYD") and customerDescription to the same name. ' +
      'Only when the quote does not name the customer, set customerName to null and put the source\'s own words in customerDescription (e.g. "a major Japanese automaker"). ' +
      "Dates as YYYY-MM-DD. Cite each item's source ID or result ID in sourceRef.";
    const parts: z.infer<typeof activitySchema>[] = [];
    if (releaseTexts.length) {
      parts.push(
        await deps.model.structured(
          "customers_partners_events",
          activitySchema,
          system(`From ${name}'s earnings releases (source IDs S…), going through every release paragraph by paragraph, list: ${rules}`),
          releaseTexts.join("\n\n"),
        ),
      );
    }
    if (results.length) {
      parts.push(
        await deps.model.structured(
          "customers_partners_events_news",
          activitySchema,
          system(`From these news results about ${name} (result IDs R…), list: ${rules}`),
          `News results:\n${formatResults(results)}`,
        ),
      );
    }
    return {
      relationships: parts.flatMap((p) => p.relationships),
      customerWins: parts.flatMap((p) => p.customerWins),
      events: parts.flatMap((p) => p.events),
    };
  };

  /** Competitors named in the 10-K, then partners, suppliers, customers and events from releases and news. */
  const relationships = guarded<S>(async (state) => {
    if (!state.company) return {};
    const evidence = new Evidence(state.evidence, now);
    const { cik, name, market } = state.company;
    const found: Relationship[] = [...state.relationships];
    const add = (r: z.infer<typeof relItem>) => {
      if (r.company.toLowerCase().includes(name.toLowerCase().split(" ")[0])) return; // the company itself
      if (unnamed(r.company)) return; // "a major Japanese automaker": a description, kept only as an unnamed customer win
      const fact = evidence.fact(`${r.company} is a ${r.type} of ${name}`, r.sourceRef, r.quote);
      if (fact && !found.some((f) => f.company.toLowerCase() === r.company.toLowerCase() && f.type === r.type)) {
        found.push({ company: r.company.trim(), type: r.type, note: r.note?.trim() || null, fact });
      }
    };

    const [tenK] = (await deps.sources.secFilings(cik, ["10-K"], 1)).value;
    if (tenK) {
      const doc = (await deps.sources.secDocument(tenK.url)).value;
      const section = extractSection(doc.text, "Competition");
      if (section) {
        const page = { ...doc, title: `${name} 10-K filed ${tenK.filingDate}, Competition section`, text: section };
        const sourceId = evidence.addSource(page, {
          type: "sec_filing",
          official: true,
          publishedAt: tenK.filingDate,
          sec: { form: "10-K", accessionNumber: tenK.accessionNumber, fiscalPeriod: tenK.reportDate },
        });
        const answer = await deps.model.structured(
          "competition_section",
          competitionSchema,
          system(
            `List the companies this section of ${name}'s annual report names as competitors (type competitor). ` +
              "If it names a company as a partner or supplier instead, use that type. Use the exact company names. Quote the words that name each one. " +
              `Cite the source as ${sourceId}.`,
          ),
          wrapUntrusted(sourceId, page),
        );
        answer.companies.forEach(add);
      }
    }

    // The company's own 10-K names no competitor (SoundHound's has no Competition section): look
    // for other companies' 10-Ks that name it in their own Competition section (Cerence's names
    // SoundHound). Code finds the sentence that names it; the model is not asked.
    if (!found.some((r) => r.type === "competitor") && deps.sources.secSearchFilings && deps.sources.secSection) {
      const word = searchName(name);
      if (word) {
        try {
          const since = new Date(now().getTime() - 540 * 24 * 3600 * 1000).toISOString().slice(0, 10);
          const hits = (await deps.sources.secSearchFilings(`"${word}"`, ["10-K"], since)).value.filter((h) => h.cik !== cik.replace(/^0+/, ""));
          const companies = new Set<string>();
          for (const hit of hits) {
            if (companies.size >= 3) break;
            if (companies.has(hit.cik)) continue; // the newest 10-K of each company only
            companies.add(hit.cik);
            const section = (
              await deps.sources.secSection(hit.url, "Competition").catch((error) => {
                if ((error as Error).name === "LimitReachedError") throw error;
                return null;
              })
            )?.value;
            const sentence = section ? sentenceNaming(section.text, word) : null;
            if (!section || !sentence) continue;
            const sourceId = evidence.addSource(
              { ...section, title: `${hit.company} 10-K filed ${hit.filedOn}, Competition section` },
              { type: "sec_filing", official: true, publishedAt: hit.filedOn, sec: { form: "10-K", accessionNumber: hit.accessionNumber, fiscalPeriod: null } },
            );
            add({ company: hit.company, type: "competitor", note: `${hit.company}'s own annual report names ${name} as a competitor.`, sourceRef: sourceId, quote: sentence });
          }
        } catch (error) {
          if ((error as Error).name === "LimitReachedError") throw error;
          // Full-text search is not available: the relationships come from releases and news only.
        }
      }
    }

    // Earnings releases already read, and recent news.
    const releaseSources = state.evidence.sources.filter((s) => s.type === "earnings_release");
    const releaseTexts: string[] = [];
    for (const s of releaseSources) {
      const doc = (await deps.sources.secDocument(s.url).catch(() => null))?.value;
      if (doc) {
        evidence.addSource({ url: s.url, title: s.title, text: doc.text.slice(0, RELEASE_CHARS) }, { type: s.type, official: true });
        releaseTexts.push(wrapUntrusted(s.id, { ...doc, title: s.title, text: doc.text.slice(0, RELEASE_CHARS) }));
      }
    }
    const results: { ref: string; title: string; url: string; snippet: string; published: string | null }[] = [];
    for (const query of [`${name} ${market} customer selects`, `${name} partnership`]) {
      try {
        for (const r of (await deps.sources.search(query, { kind: "news", limit: 5 })).value) {
          if (!results.some((x) => x.url === r.url)) results.push({ ref: `R${results.length + 1}`, ...r });
        }
      } catch (error) {
        if ((error as Error).name === "LimitReachedError") throw error;
      }
    }

    // Releases and news are read in separate model calls: in one call, the news results crowd out
    // the releases' own lines ("Stellantis increased overall unit adoption…" was left out for SoundHound).
    const answer = await readActivity(name, releaseTexts, results);

    const refToSource = (ref: string): string | null => {
      if (/^S\d+$/.test(ref)) return evidence.hasSource(ref) ? ref : null;
      const r = results.find((x) => x.ref === ref);
      return r
        ? evidence.addSource(
            {
              url: r.url,
              title: r.title,
              text: `${r.title}
${r.snippet}`,
            },
            { type: "news", official: false, publishedAt: r.published },
          )
        : null;
    };
    for (const r of answer.relationships) {
      const sourceId = refToSource(r.sourceRef);
      if (sourceId) add({ ...r, sourceRef: sourceId });
    }
    const customerWins = [...state.customerWins];
    for (const w of answer.customerWins) {
      const sourceId = refToSource(w.sourceRef);
      const fact = sourceId
        ? evidence.claimFact(`${w.customerName ?? w.customerDescription} chose ${name}'s ${w.product}`, sourceId, w.quote, w.date)
        : null;
      if (fact) {
        customerWins.push({
          customerName: w.customerName?.trim() || null,
          customerDescription: w.customerDescription.trim(),
          product: w.product.trim(),
          date: fact.asOf,
          fact,
        });
      }
    }
    const events = [...state.events];
    for (const e of answer.events) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
      const sourceId = refToSource(e.sourceRef);
      const fact = sourceId ? evidence.claimFact(e.claim, sourceId, e.quote, e.date) : null;
      if (fact) events.push({ date: e.date, type: e.type, fact });
    }
    return { relationships: found, customerWins, events, evidence: evidence.snapshot() };
  });

  const review = async (state: S): Promise<Partial<S>> => {
    if (state.cancelled) return {};
    const sourceTitle = (f: Fact) => state.evidence.sources.find((s) => s.id === f.sourceIds[0])?.title ?? f.sourceIds[0];
    const decision = interrupt<DeepDiveReviewRequest, DeepDiveReviewDecision>({
      kind: "review",
      mode: "deep_dive",
      company: state.company?.name ?? state.input.company,
      relationships: state.relationships.map((r, index) => ({
        index,
        company: r.company,
        type: r.type,
        note: r.note,
        quote: r.fact.quote,
        source: sourceTitle(r.fact),
      })),
      customerWins: state.customerWins.map((w) => ({
        customer: w.customerName ?? w.customerDescription,
        named: w.customerName !== null,
        product: w.product,
        quote: w.fact.quote,
      })),
      limitHit: state.limitHit,
    });
    if (decision?.action === "cancel") return { cancelled: true };
    const remove = new Set(decision?.remove ?? []);
    const relabel = new Map((decision?.relabel ?? []).map((r) => [r.index, r.type]));
    const relationships = state.relationships
      .map((r, i) =>
        relabel.has(i) ? { ...r, type: relabel.get(i)!, note: `${r.note ? `${r.note}. ` : ""}Label changed at your review.` } : r,
      )
      .filter((_, i) => !remove.has(i));
    return { relationships, toAdd: (decision?.add ?? []).map((a) => a.trim()).filter(Boolean) };
  };

  /** Looks up companies the user added at the review, in the news. */
  const addCompanies = guarded<S>(async (state) => {
    if (!state.company || state.toAdd.length === 0) return { toAdd: [] };
    const evidence = new Evidence(state.evidence, now);
    const relationships = [...state.relationships];
    const { name } = state.company;
    for (const other of state.toAdd) {
      const results = (await deps.sources.search(`${name} ${other}`, { kind: "news", limit: 5 })).value.map((r, i) => ({
        ref: `R${i + 1}`,
        ...r,
      }));
      const answer = await deps.model.structured(
        "classify_added_company",
        z.object({ relationship: relItem.nullable() }),
        system(
          `Using only these results, say how ${other} relates to ${name}: competitor, partner, supplier or customer, with a quote. If the results do not say, return null.`,
        ),
        formatResults(results),
      );
      const r = answer.relationship;
      const hit = r ? results.find((x) => x.ref === r.sourceRef) : undefined;
      if (r && hit) {
        const sourceId = evidence.addSource(
          {
            url: hit.url,
            title: hit.title,
            text: `${hit.title}
${hit.snippet}`,
          },
          { type: "news", official: false, publishedAt: hit.published },
        );
        const fact = evidence.fact(`${other} is a ${r.type} of ${name}`, sourceId, r.quote);
        if (fact) relationships.push({ company: other, type: r.type, note: "Added at your review.", fact });
      } else {
        evidence.note(`${other}: no source found that says how it relates to ${name}, so it was not added.`);
      }
    }
    return { relationships, toAdd: [], evidence: evidence.snapshot() };
  });

  const openings = guarded<S>(async (state) => {
    const evidence = new Evidence(state.evidence, now);
    const items = [
      ...state.revenue.map((r) => r.fact),
      ...state.relationships.map((r) => r.fact),
      ...state.customerWins.map((w) => w.fact),
      ...state.events.map((e) => e.fact),
    ];
    if (items.length === 0) return {};
    const lines = [...items.map((f) => `${f.id}: ${f.claim}`), ...state.derived.map((d) => `${d.id}: ${d.claim}: ${d.amount} ${d.unit}`)];
    const answer = await deps.model.structured(
      "openings_and_risks",
      openingsSchema,
      system(
        `A founder with a small company is looking at the ${state.company?.market ?? state.input.market} market, which ${state.company?.name ?? state.input.company} leads. ` +
          "Write: smallCompany, gaps a small company could realistically fill; largeCompanyOnly, areas only large companies can enter, and why; risks of the market leader that matter to the founder. " +
          "Each point is your analysis and must list in basedOn the IDs (F…, D…) it rests on. Use only these facts.",
      ),
      lines.join("\n"),
    );
    const list = (xs: { text: string; basedOn: string[] }[]) => xs.map((x) => evidence.analysis(x.text, x.basedOn));
    return {
      openings: { smallCompany: list(answer.smallCompany), largeCompanyOnly: list(answer.largeCompanyOnly) },
      risks: list(answer.risks),
      evidence: evidence.snapshot(),
    };
  });

  /** EU-funded research projects of the report's companies, from CORDIS (code only, no model; see eu-funding.ts). */
  const euFunding = async (state: S): Promise<Partial<S>> => {
    if (state.cancelled || !euStepAllowed(state.limitHit)) return {};
    try {
      const evidence = new Evidence(state.evidence, now);
      const { section, notes } = await findEuFunding([
        ...(state.company ? [{ name: state.company.name }] : []),
        ...state.relationships.map((r) => ({ name: r.company })),
      ], deps.sources, evidence);
      for (const n of notes) evidence.note(n);
      return { euFunding: section, evidence: evidence.snapshot() };
    } catch (error) {
      // A time or cost limit reached during the lookup: the report goes on without the section.
      if (error instanceof LimitReachedError) return {};
      throw error;
    }
  };

  const finalize = async (state: S): Promise<Partial<S>> => {
    if (state.cancelled) return {};
    const company = state.company;
    const draft: DeepDiveReport = {
      schemaVersion: 1,
      mode: "deep_dive",
      runId: state.runId,
      title: reportTitle(deps.language ?? "en", company?.name ?? state.input.company, state.input.market),
      createdAt: now()
        .toISOString()
        .replace(/\.\d{3}Z$/, "Z"),
      input: state.input,
      sources: state.evidence.sources,
      body: {
        company: {
          name: company?.name ?? state.input.company,
          ticker: company?.ticker ?? tickerFrom(state.input.company) ?? "?",
          cik: company?.cik ?? null,
          market: state.input.market,
        },
        revenue: state.revenue,
        derived: state.derived,
        relationships: state.relationships,
        customerWins: state.customerWins,
        events: state.events,
        openings: state.openings,
        risks: state.risks,
        ...(state.euFunding ? { euFunding: state.euFunding } : {}),
      },
    };
    // First fix what can be fixed (with one model call at most), then remove what still breaks a rule.
    let repaired: { report: Report; fixed: string[] } = { report: draft, fixed: [] };
    if (!state.limitHit) {
      try {
        repaired = await repairBeforeRemoval(draft, deps.model);
      } catch (error) {
        if ((error as Error).name !== "LimitReachedError") throw error;
      }
    }
    const { report, removed } = checkAndRepair(repaired.report);
    return { draft: report, removed: [...repaired.fixed.map((f) => `Fixed: ${f}`), ...removed] };
  };

  const counts = (r: Report) => {
    const b = (r as DeepDiveReport).body;
    return {
      revenueLines: b.revenue.length,
      oneOffItems: b.revenue.filter((x) => x.type === "one_off").length,
      competitors: b.relationships.filter((x) => x.type === "competitor").length,
      partnersSuppliersCustomers: b.relationships.filter((x) => x.type !== "competitor").length,
      customerWins: b.customerWins.length,
      events: b.events.length,
      sources: r.sources.length,
    };
  };

  return new StateGraph(DeepDiveState)
    .addNode("resolve_company", staged(deps, "resolve_company", resolve))
    .addNode("read_revenue", staged(deps, "read_revenue", revenue))
    .addNode("find_relationships", staged(deps, "find_relationships", relationships))
    .addNode("review", staged(deps, "review", review))
    .addNode("add_companies", staged(deps, "add_companies", addCompanies))
    .addNode("eu_funding", staged(deps, "eu_funding", euFunding))
    .addNode("write_openings", staged(deps, "write_openings", openings))
    .addNode("finalize", staged(deps, "finalize", finalize))
    .addNode("save", staged(deps, "save", saveNode<S>(deps, counts)))
    .addEdge(START, "resolve_company")
    .addEdge("resolve_company", "read_revenue")
    .addEdge("read_revenue", "find_relationships")
    .addEdge("find_relationships", "review")
    .addConditionalEdges("review", (s: S) => (s.cancelled ? END : s.toAdd.length > 0 && !s.limitHit ? "add_companies" : "eu_funding"), [
      END,
      "add_companies",
      "eu_funding",
    ])
    .addEdge("eu_funding", "write_openings")
    .addEdge("add_companies", "review")
    .addEdge("write_openings", "finalize")
    .addEdge("finalize", "save")
    .addEdge("save", END)
    .compile({ checkpointer });
}
