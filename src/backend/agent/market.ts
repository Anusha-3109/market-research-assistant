import { FIGURE_QUESTIONS, figurePlaceSchema, figureProductSchema, relevanceOf, scopeNote } from "@/backend/agent/relevance";
import { Annotation, END, interrupt, START, StateGraph, type BaseCheckpointSaver } from "@langchain/langgraph";
import { z } from "zod";
import { euStepAllowed, findEuFunding } from "@/backend/agent/eu-funding";
import { LimitReachedError } from "@/backend/agent/budget";
import { checkAndRepair, guarded, repairBeforeRemoval, reportTitle, saveNode, staged, type AgentDeps, type CommonState } from "@/backend/agent/common";
import { countryCode, countryTld, onCountryDomain, countryCurrency, cordisCountryCode } from "@/backend/agent/countries";
import { amountInQuote, emptyEvidence, Evidence, hostOf, matchQuote, normaliseForQuote, sameSite, siteOf, type EvidenceSnapshot } from "@/backend/agent/evidence";
import { formatResults, system } from "@/backend/agent/prompts";
import type { MarketReport, Report } from "@/backend/report/schema";
import { offersText } from "@/backend/sources/free";
import { checkedTrendFigure } from "@/backend/report/trend-figure";
import type { PageContent } from "@/backend/sources/types";
import { wrapUntrusted } from "@/backend/sources/untrusted";

/**
 * Workflow 1, "Market for a product": find who really competes in a country,
 * verify each company on its own website, pause for the user's review, read
 * prices first-hand, add market figures and trends, write the analysis,
 * check the report, and save it only with the user's approval.
 */

type Competitor = MarketReport["body"]["competitors"][number];
type Price = MarketReport["body"]["prices"][number];
type Body = MarketReport["body"];

export interface Candidate {
  name: string;
  website: string | null;
  /** The company's own site, from a search result about the product that named it (tldv.io for tl;dv). */
  site?: string;
  /** The company that makes it, when it is a product sold under its own name ("Microsoft" for Dragon Copilot). */
  maker?: string;
}

/** Per competitor: where its prices may be. Kept apart from the report's competitor entry. */
interface PriceHint {
  competitorId: string;
  pricingUrl: string | null;
}

/** Candidates are checked until this many are confirmed, or this many have been checked. */
export const MAX_KEPT = 8;
export const MAX_CHECKED = 14;
/**
 * Candidates after the eighth are checked only while the run keeps this much in hand
 * for prices and market figures: at most half its time used, and room for searches and pages.
 */
const EXTRA_TIME_SHARE = 0.5;
const EXTRA_RESERVE = 8;
/** Comparison articles read to find candidates, and how much of each is given to the model. */
const MAX_ARTICLES = 3;
const ARTICLE_CHARS = 8_000;
const COMPARISON = /\b(best|top \d+|\d+ best|vergleich|comparison|compared|alternatives|beste|im test|ranking|meilleurs|mejores|vergelijking|vergelijken|comparatif|comparativa|comparativo|confronto|migliori)\b/i;
/** Pages that only list companies (revenuebase.ai/companies/…): read last, as they say little about who leads a market. */
const DIRECTORY_PAGE = /\/(companies|company-list|directory|directories|verzeichnis|vendors|startups)(\/|$)/i;
/** How many competitors without a price get a search of their own site for price pages. */
const MAX_SITE_SEARCHES = 3;
/** "Price" in the languages most often met, so a site search finds price pages in any of them. */
const PRICE_WORDS = "(price OR Preis OR prix OR precio OR prijs OR prezzo OR pris OR cena)";
const NOT_LISTED =
  /(wikipedia|linkedin|facebook|instagram|youtube|twitter|x\.com|amazon\.|ebay\.|trustpilot|reddit|glassdoor|crunchbase|bloomberg|sourceforge|tavily\.com|wiki|github\.com|gitlab\.com|datanyze|zoominfo|owler|cbinsights|pitchbook|tracxn|rocketreach|dnb\.com|medium\.com|g2\.com|capterra|getapp|softwareadvice|producthunt|alternativeto|saasworthy|apps\.apple|play\.google|chrome\.google)/i;

export const MarketState = Annotation.Root({
  runId: Annotation<string>,
  input: Annotation<{ product: string; country: string }>,
  queries: Annotation<string[]>({ reducer: (_, b) => b, default: () => [] }),
  /** Other names the product goes by, in English and the country's language (cleanOtherNames). */
  otherNames: Annotation<string[]>({ reducer: (_, b) => b, default: () => [] }),
  /** The search in the country's language: its results count as local, like those of a search naming the country. */
  localQuery: Annotation<string | null>({ reducer: (_, b) => b, default: () => null }),
  pending: Annotation<Candidate[]>({ reducer: (_, b) => b, default: () => [] }),
  competitors: Annotation<Competitor[]>({ reducer: (_, b) => b, default: () => [] }),
  priceHints: Annotation<PriceHint[]>({ reducer: (_, b) => b, default: () => [] }),
  prices: Annotation<Price[]>({ reducer: (_, b) => b, default: () => [] }),
  marketFigures: Annotation<Body["marketFigures"]>({ reducer: (_, b) => b, default: () => [] }),
  trends: Annotation<Body["trends"]>({ reducer: (_, b) => b, default: () => [] }),
  euFunding: Annotation<Body["euFunding"] | null>({ reducer: (_, b) => b, default: () => null }),
  overview: Annotation<Body["overview"]>({ reducer: (_, b) => b, default: () => [] }),
  swot: Annotation<Body["swot"]>({
    reducer: (_, b) => b,
    default: () => ({ strengths: [], weaknesses: [], opportunities: [], threats: [] }),
  }),
  evidence: Annotation<EvidenceSnapshot>({ reducer: (_, b) => b, default: emptyEvidence }),
  limitHit: Annotation<string | null>({ reducer: (_, b) => b, default: () => null }),
  removed: Annotation<string[]>({ reducer: (_, b) => b, default: () => [] }),
  draft: Annotation<Report | null>({ reducer: (_, b) => b, default: () => null }),
  cancelled: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
  saved: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
});

export type MarketStateType = typeof MarketState.State;
type S = MarketStateType & CommonState;

export interface MarketReviewRequest {
  kind: "review";
  mode: "market";
  product: string;
  country: string;
  competitors: {
    id: string;
    name: string;
    website: string | null;
    included: boolean;
    reason: string | null;
    evidence: string[];
  }[];
  limitHit: string | null;
}

export interface MarketReviewDecision {
  action: "approve" | "cancel";
  remove?: string[];
  add?: { name: string; website?: string | null }[];
}

// ------------------------------------------------------- model answers

const planSchema = z.object({
  queries: z.array(z.string().min(3)).min(2).max(5),
  /** Other names for the same kind of product, in English and the country's language. */
  otherNames: z.array(z.string()).max(6),
  /** One search in the country's language for comparison articles local buyers read. */
  comparisonQuery: z.string(),
});

const candidatesSchema = z.object({
  companies: z
    .array(z.object({ name: z.string().min(1), website: z.string().nullable(), maker: z.string().nullable(), resultRefs: z.array(z.string()).min(1) }))
    .max(16),
});

/** The second list: companies the first one left out (at most 10). */
const moreCandidatesSchema = z.object({
  companies: z
    .array(z.object({ name: z.string().min(1), website: z.string().nullable(), maker: z.string().nullable(), resultRefs: z.array(z.string()).min(1) }))
    .max(10),
});

/** How each listed company is given; the same for both lists. */
const CANDIDATE_RULES =
  "Give each company's own website if shown, else null, and the IDs (R…) of every result or article that mentions the company. " +
  'When the product is sold under its own name by a larger company, list the product with its maker as the results name it (name "Dragon Copilot" or "Dragon Medical One", maker "Microsoft" or "Nuance"); otherwise maker is null. ' +
  "Do not list directories, marketplaces, review sites or news sites themselves.";

const claimSchema = z.object({ answer: z.enum(["yes", "no", "unclear"]), quote: z.string() });

const priceItem = z.object({
  plan: z.string().min(1),
  amount: z.number().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  period: z.enum(["one_time", "per_week", "per_month", "per_year", "per_unit", "other"]),
  quote: z.string(),
});

const verifySchema = z.object({
  sellsProduct: claimSchema,
  sellsInCountry: claimSchema,
  reasonIfNot: z.string().nullable(),
  pricingUrl: z.string().nullable(),
  prices: z.array(priceItem).max(6),
});

const pricesSchema = z.object({
  prices: z.array(priceItem).max(6),
  /** When the page gives no amount but says to ask for the price: that sentence, word for word. */
  onRequest: z.string().nullable(),
});

const marketSchema = z.object({
  figures: z
    .array(
      z.object({
        label: z.string().min(1),
        amount: z.number().nullable(),
        unit: z.string().min(1),
        year: z.number().int().nullable(),
        resultRef: z.string(),
        quote: z.string(),
        /** What the figure is about, so code can leave out a figure for another market (see relevance.ts). */
        product: figureProductSchema,
        place: figurePlaceSchema,
      }),
    )
    .max(5),
  trends: z
    .array(
      z.object({
        claim: z.string().min(1),
        resultRef: z.string(),
        quote: z.string(),
        /** The share or growth rate in percent the trend states, for the trends chart; null when it states none. */
        figure: z
          .object({
            label: z.string(),
            value: z.number(),
            year: z.number().int().nullable(),
            /** The same percentage for other years the quote states, for a line; empty when it states one year. */
            otherYears: z.array(z.object({ year: z.number().int(), value: z.number() })).max(6),
          })
          .nullable(),
      }),
    )
    .max(5),
});

const analysisList = z.array(z.object({ text: z.string().min(1), basedOn: z.array(z.string()) })).max(4);
const writeSchema = z.object({
  overview: analysisList,
  strengths: analysisList,
  weaknesses: analysisList,
  opportunities: analysisList,
  threats: analysisList,
});

/**
 * Merges the model's list by company ("Otter.ai Inc" and "Otter.ai" are one) and
 * ranks it by how many search results mention each company, then by the first
 * result that does. The order no longer depends on how the model listed them.
 * Companies named by a result of a search for the country (`localRefs`) or by a
 * comparison article that was read (`articleRefs`) come first, so checks go to likely
 * sellers there before names that are only frequent in search snippets.
 */
export function rankCandidates(
  companies: { name: string; website: string | null; maker?: string | null; resultRefs: string[] }[],
  validRefs: string[],
  localRefs: readonly string[] = validRefs,
  urlOf?: (ref: string) => string | undefined,
  articleRefs: readonly string[] = [],
): Candidate[] {
  const merged = new Map<string, { name: string; website: string | null; maker: string | null; refs: Set<string> }>();
  for (const c of companies) {
    const key = brandKey(c.name);
    if (!key) continue;
    const refs = c.resultRefs.filter((r) => validRefs.includes(r));
    if (refs.length === 0) continue; // not named by any result: left out
    const website = c.website && /^https?:\/\//.test(c.website) && !NOT_LISTED.test(c.website) ? c.website : null;
    // A maker only when it is another company than the product itself ("Microsoft" for Dragon Copilot).
    const maker = c.maker && brandKey(c.maker).length >= 3 && brandKey(c.maker) !== key ? plainName(c.maker.trim()) : null;
    const seen = merged.get(key);
    if (seen) {
      refs.forEach((r) => seen.refs.add(r));
      seen.website ??= website;
      seen.maker ??= maker;
    } else merged.set(key, { name: plainName(c.name.trim()), website, maker, refs: new Set(refs) });
  }
  const first = (refs: Set<string>) => Math.min(...[...refs].map((r) => validRefs.indexOf(r)));
  const local = (refs: Set<string>) => ([...refs].some((r) => localRefs.includes(r) || articleRefs.includes(r)) ? 1 : 0);
  return [...merged.values()]
    .sort((a, b) => local(b.refs) - local(a.refs) || b.refs.size - a.refs.size || first(a.refs) - first(b.refs))
    .map(({ name, website, maker, refs }) => {
      // A result that named the company and is on its own site (by its address) gives the site directly.
      const own = urlOf && validRefs.filter((r) => refs.has(r)).map(urlOf).find((u) => u && !NOT_LISTED.test(u) && siteOfBrand(u, name));
      return { name, website, ...(own ? { site: mainSite(own) } : {}), ...(maker ? { maker } : {}) };
    });
}

/**
 * The comparison articles to read for candidates, at most `max`: those found by a
 * search for the country first, pages that only list companies last, otherwise in
 * the order the searches found them. Directories, marketplaces and social sites never.
 */
export function pickArticles<R extends { title: string; url: string; local: boolean }>(results: readonly R[], max: number): R[] {
  const usable = results.filter((r) => COMPARISON.test(r.title) && !NOT_LISTED.test(r.url));
  const rank = (r: R) => (r.local ? 0 : 1) + (DIRECTORY_PAGE.test(r.url) ? 2 : 0);
  return usable
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .slice(0, max)
    .map(({ r }) => r);
}

/**
 * The brand in its usual spellings, letters and digits only: "Heidi AI" →
 * ["heidiai", "heidi"], so heidihealth.com is matched as well as heidi.ai.
 */
export function brandVariants(name: string): string[] {
  // "Tandem Health / Eterno", "Tandem Health (Eterno)": each name on its own.
  const parts = [name, ...name.split(/[/()|,]/)].map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    const key = brandKey(part);
    const short = key.replace(/(ai|app|hq|health|labs|io)$/, "");
    for (const v of [key, short]) if (v.length >= 3 && !out.includes(v)) out.push(v);
  }
  return out;
}

/** First words that are too common to name a company's site on their own ("Smart Notes" is not smart.com). */
const COMMON_FIRST_WORDS = new Set(["the", "get", "hey", "smart", "open", "easy", "best", "top", "meet", "your", "one", "super", "auto", "team", "voice", "speech", "note", "notes", "doc", "docs", "chat", "data", "cloud", "digital", "health", "med", "medical", "mind", "ask", "simple", "quick", "live", "my", "go", "hi", "ai", "app"]);

/**
 * The first word of a brand of several words, when a site may be named after it alone:
 * "Noa Notes" → "noa" (noa.ai). Null for one-word names and common words. Only an
 * address named exactly this counts (siteOfBrand), never one that merely contains it.
 */
export function firstWordBrand(name: string): string | null {
  const words = plainName(name).split(/[\s/()|,]+/).filter(Boolean);
  if (words.length < 2) return null;
  const first = words[0].toLowerCase().replace(/[^a-z0-9]/g, "");
  return first.length >= 3 && !COMMON_FIRST_WORDS.has(first) ? first : null;
}

/**
 * True when an address belongs to the brand: its name is the brand (sally.io), or
 * contains it when the brand is long enough not to match by chance (meetjamie.ai, not
 * canada.ca for Ada), or is exactly the brand's first word (noa.ai for Noa Notes).
 */
export function siteOfBrand(url: string, name: string): boolean {
  let label: string;
  let host: string;
  try {
    label = brandLabel(url);
    host = hostOf(url).replace(/[^a-z0-9]/g, "");
  } catch {
    return false;
  }
  return brandVariants(name).some((v) => v.length >= 3 && (label === v || (v.length >= 5 && host.includes(v)))) || label === firstWordBrand(name);
}

/** Pages whose address says they are about prices; prices there belong to the site's company. */
const PRICING_PAGE = /(pricing|prices|preise|price|plans|tarif|kosten|abonnement|subscription)/i;

/**
 * Words that say a sentence is about the price, in the app's languages. "On request" is kept only
 * when its sentence names the price: "book a demo" alone does not say the price is not published.
 */
const PRICE_TALK = /(pric|preis|prijs|prix|precio|prezz|tarif|kosten|cost|quote|angebot|offerte|devis|presupuesto|preventivo|cotizaci)/i;

/** Whether a sentence the model gave as "price on request" really talks about the price. */
export function talksAboutPrice(sentence: string): boolean {
  return PRICE_TALK.test(sentence);
}

/** Plan words that say nothing about whose product a price is for. */
const GENERIC_PLAN = /^(free|basic|starter|start|plus|pro|premium|business|team|teams|enterprise|standard|personal|individual|monthly|annual|yearly|per|ab|from|the|plan|tarif|einzel|kostenlos|gratis)$/i;

/**
 * True when a price on a page found by site search belongs to this company:
 * its name appears in the quote or shortly before it on the page, and the plan
 * is not named after another product ("Otter Pro" on a tl;dv blog post).
 */
export function priceBelongsTo(company: string, plan: string, quote: string, pageText: string, others: readonly string[] = []): boolean {
  const key = brandKey(company);
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  // Other companies in the run: a quote that names one, or one named after this company
  // just before the quote, is about that company (a review of Sally on tl;dv's blog).
  const otherKeys = others.flatMap(brandVariants).filter((k) => k.length >= 3 && k !== key && !k.includes(key) && !key.includes(k));
  if (!squash(quote).includes(key) && otherKeys.some((k) => squash(quote).includes(k))) return false;
  const firstWord = plan.trim().split(/\s+/)[0] ?? "";
  if (firstWord && !GENERIC_PLAN.test(firstWord) && !squash(firstWord).includes(key) && !key.includes(squash(firstWord))) {
    if (/^[A-Z]/.test(firstWord)) return false; // a plan named after something else
  }
  if (squash(quote).includes(key)) return true;
  const at = pageText.indexOf(quote.trim().slice(0, 30));
  if (at === -1) return false;
  const before = squash(pageText.slice(Math.max(0, at - 300), at));
  const own = before.lastIndexOf(key);
  if (own === -1) return false;
  return !otherKeys.some((k) => before.lastIndexOf(k) > own);
}

/** The site's main pricing page, without a country section: https://www.meetjamie.ai/de/ → https://www.meetjamie.ai/pricing. */
export function mainPricingPage(website: string): string | null {
  try {
    return new URL("/pricing", website).toString();
  } catch {
    return null;
  }
}

/**
 * A page of the company's own site that is about other products: a review, a comparison or
 * a list of alternatives (tldv.io/blog/sally-ai-review, meetjamie.ai/blog/pocket-alternatives).
 * Its prices are other companies' prices, so it is not read for prices.
 */
export function aboutOtherProducts(url: string, company: string, others: readonly string[] = []): boolean {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname).toLowerCase();
  } catch {
    return false;
  }
  if (/(alternative|alternativen|alternatieven|-vs-|\bvs\b|versus|review|compar|vergleich|vergelijk|comparatif)/.test(path)) return true;
  const key = brandKey(company);
  const squashed = path.replace(/[^a-z0-9]/g, "");
  return others.flatMap(brandVariants).some((k) => k.length >= 3 && k !== key && !k.includes(key) && !key.includes(k) && squashed.includes(k));
}

/** Names of countries in English and in their own language, for checking that a quote is about the country. */
const COUNTRY_WORDS: Record<string, string[]> = {
  germany: ["germany", "german", "deutschland", "deutsch", "deutsche", "deutschen"],
  austria: ["austria", "austrian", "österreich", "österreichisch"],
  switzerland: ["switzerland", "swiss", "schweiz", "suisse", "svizzera"],
  france: ["france", "french", "français", "française"],
  netherlands: ["netherlands", "dutch", "nederland", "holland"],
  "united kingdom": ["united kingdom", "uk", "britain", "british", "england"],
  spain: ["spain", "spanish", "españa", "español"],
  italy: ["italy", "italian", "italia", "italiano"],
  "united states": ["united states", "usa", "u.s.", "america", "american"],
};

/** True when a quote names the country (in English or its own language). */
export function namesCountry(quote: string, country: string): boolean {
  const key = country.trim().toLowerCase();
  const words = COUNTRY_WORDS[key] ?? COUNTRY_WORDS[Object.keys(COUNTRY_WORDS).find((k) => COUNTRY_WORDS[k].includes(key)) ?? ""] ?? [key];
  const q = quote.toLowerCase();
  return words.some((w) => new RegExp(`(^|[^\\p{L}])${w.replace(/[.]/g, "\\.")}`, "u").test(q));
}

/** Words of a product name that say nothing about which product it is. */
const GENERIC_PRODUCT_WORDS = new Set(["software", "tool", "tools", "service", "services", "platform", "solution", "solutions", "with", "from", "that", "your"]);

/**
 * The start (five letters) of each telling word of the product, to see whether a
 * search result is about it: "AI meeting assistant" → ["meeti", "assis"], which also
 * match "KI-Meeting-Assistent".
 */
export function productWords(product: string): string[] {
  return [
    ...new Set(
      product
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w.length >= 4 && !GENERIC_PRODUCT_WORDS.has(w))
        .map((w) => w.slice(0, 5)),
    ),
  ];
}

/** True when a text (a search result's title and snippet) mentions the product, by its name or one of its other names. */
export function mentionsProduct(text: string, product: string, otherNames: readonly string[] = []): boolean {
  const t = text.toLowerCase();
  return [product, ...otherNames].flatMap(productWords).some((w) => t.includes(w));
}

/**
 * The model's other names for the product, kept only when usable: at most five,
 * short, not the product itself, and with a word that says what the product is
 * ("AI medical scribe", "KI-Arztbrief"; not "AI" or "software").
 */
export function cleanOtherNames(names: readonly string[], product: string): string[] {
  const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.replace(/\s+/g, " ").trim();
    if (name.length < 3 || name.length > 60 || productWords(name).length === 0) continue;
    if (key(name) === key(product) || out.some((o) => key(o) === key(name))) continue;
    out.push(name);
    if (out.length === 5) break;
  }
  return out;
}

/** For the model's instructions: the product's other names, or nothing. */
const alsoCalled = (names: readonly string[]) => (names.length ? ` It also goes by other names: ${names.map((n) => `"${n}"`).join(", ")}.` : "");

/**
 * The product's page on its maker's site, from search results: Dragon Copilot on
 * microsoft.com. Only a result on the maker's own site whose title or snippet
 * names the product; null otherwise, so a maker's page about something else is never taken.
 */
export function makerProductPage(results: readonly { url: string; title: string; snippet: string }[], name: string, maker: string): string | null {
  const product = brandKey(name);
  if (product.length < 3 || brandKey(maker).length < 3) return null;
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return results.find((r) => !NOT_LISTED.test(r.url) && siteOfBrand(r.url, maker) && squash(`${r.title} ${r.snippet}`).includes(product))?.url ?? null;
}

/**
 * Legal forms and postcodes that only a registered address in the country has, for
 * a legal notice that never names the country: "wespond UG (haftungsbeschränkt),
 * 51503 Rösrath" is in Germany. Both must be in the quote.
 */
const LEGAL_SIGNS: Record<string, { form: RegExp; postcode: RegExp }> = {
  germany: { form: /\b(gmbh|ug|ag|kg|ohg|e\.\s?k\.|gbr|se)(\b|\s|$)/i, postcode: /(^|\D)\d{5}\s+\p{Lu}/u },
  netherlands: { form: /\b(b\.\s?v\.|n\.\s?v\.|v\.\s?o\.\s?f\.)/i, postcode: /\b\d{4}\s?[A-Z]{2}\b/ },
  france: { form: /\b(sas|sasu|sarl|eurl|sa)\b/i, postcode: /(^|\D)\d{5}\s+\p{Lu}/u },
  spain: { form: /\b(s\.\s?l\.|s\.\s?a\.|s\.\s?l\.\s?u\.)/i, postcode: /(^|\D)\d{5}\s+\p{Lu}/u },
  italy: { form: /\b(s\.\s?r\.\s?l\.|s\.\s?p\.\s?a\.)/i, postcode: /(^|\D)\d{5}\s+\p{Lu}/u },
};

/** True when a legal-notice quote shows an address registered in the country, by name or by its legal form and postcode. */
export function legalAddressIn(quote: string, country: string): boolean {
  if (namesCountry(quote, country)) return true;
  const signs = LEGAL_SIGNS[country.trim().toLowerCase()];
  return Boolean(signs && signs.form.test(quote) && signs.postcode.test(quote));
}

/** Words about where data is kept, which say nothing about where a product is sold. */
const HOSTING = /(hosting|hosted|server|rechenzentr|data stays|data is stored|stored in|data cent|daten bleiben|gespeichert|dsgvo|gdpr|h[ée]bergement|sauvegard|stockage|iso ?27001)/i;
/** Words that do say something about selling, customers or where a company is. */
const SELLING = /(customers?|kunden|clients|available in|erhältlich|verfügbar|buy|kaufen|bestellen|pricing|preise|tarif|€|made in|built in|based in|aus deutschland|sitz in|office|büro|standort)/i;

/** True when a quote is about data hosting only, e.g. "Data stays in the EU". */
export function onlyAboutHosting(quote: string): boolean {
  return HOSTING.test(quote) && !SELLING.test(quote);
}

/**
 * The company's main site for an address: "https://help.otter.ai/hc/en-us" →
 * "https://otter.ai/". "www." and the country's own domain are kept as they are.
 */
export function mainSite(url: string): string {
  const u = new URL(url);
  const host = u.hostname.toLowerCase();
  const root = siteOf(url);
  return host === root || host === `www.${root}` ? `${u.origin}/` : `${u.protocol}//${root}/`;
}

/**
 * The address of a site's legal notice (Impressum, imprint, mentions légales),
 * found among the page's links and on the same site. Null when there is none.
 */
export function legalNoticeUrl(pageText: string, pageUrl: string): string | null {
  const links = [...pageText.matchAll(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g)].map((m) => ({ label: m[1], url: m[2] }));
  return legalNoticeLink(links, pageUrl);
}

/** The same, among links taken from a page's HTML (footer included). */
export function legalNoticeLink(links: { label: string; url: string }[], pageUrl: string): string | null {
  const legal = /(impressum|imprint|legal[- ]?notice|mentions[- ]l[ée]gales|aviso[- ]legal|colofon|note[- ]legali)/i;
  const hit = links.find((l) => (legal.test(l.label) || legal.test(l.url)) && sameSite(l.url, pageUrl));
  return hit ? hit.url : null;
}

/** True when an address is a version of a site for the country: a country domain (x.de) or path (/de/, /de-de/). */
export function countryVersion(url: string, country: string): boolean {
  if (onCountryDomain(url, country)) return true;
  const tld = countryTld(country);
  if (!tld || tld.includes(".")) return false;
  try {
    const first = new URL(url).pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
    return first === tld || first.startsWith(`${tld}-`) || first.startsWith(`${tld}_`);
  } catch {
    return false;
  }
}

/**
 * The country version of a site, when the page read is not it: a link on the
 * page to the same site in the country's path (/de/, /de-de/, /nl/), else the
 * usual address ({origin}/de/). Null when the page already is that version or
 * the country has no two-letter code.
 */
export function countryPathVersion(pageText: string, pageUrl: string, country: string): string | null {
  if (countryVersion(pageUrl, country)) return null;
  const tld = countryTld(country);
  if (!tld || tld.includes(".")) return null;
  const links = [...pageText.matchAll(/\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)].map((m) => m[1]);
  const linked = links.find((l) => sameSite(l, pageUrl) && countryVersion(l, country));
  if (linked) {
    // The section's home, not a deep page: https://x.io/de/blog/… → https://x.io/de/
    const u = new URL(linked);
    return `${u.origin}/${u.pathname.split("/").filter(Boolean)[0]}/`;
  }
  try {
    return `${new URL(pageUrl).origin}/${tld}/`;
  } catch {
    return null;
  }
}

/**
 * Links on a page to pricing pages of the same site, best first: those inside
 * the country's path (/de/preise) before the rest.
 */
export function pricingLinks(pageText: string, pageUrl: string, country: string): string[] {
  const links = [...pageText.matchAll(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g)]
    .map((m) => ({ label: m[1], url: m[2].split("#")[0] }))
    .filter((l) => sameSite(l.url, pageUrl) && (PRICING_PAGE.test(l.label) || PRICING_PAGE.test(new URL(l.url).pathname)) && !/\/blog\//i.test(l.url));
  const unique = [...new Set(links.map((l) => l.url))];
  return [...unique.filter((u) => countryVersion(u, country)), ...unique.filter((u) => !countryVersion(u, country))];
}

/** The usual names of a pricing page in the country's language, after the country path: /de/preise, /nl/prijzen. */
const PRICING_WORDS: Record<string, string[]> = {
  de: ["preise", "pricing"], at: ["preise", "pricing"], ch: ["preise", "pricing"], nl: ["prijzen", "pricing"], be: ["prijzen", "pricing"],
  fr: ["tarifs", "pricing"], es: ["precios", "pricing"], it: ["prezzi", "pricing"], pt: ["precos", "pricing"], pl: ["cennik", "pricing"],
  se: ["priser", "pricing"], dk: ["priser", "pricing"], no: ["priser", "pricing"], fi: ["hinnat", "pricing"],
};

/** The home of a site's country version: protokolla.de → https://protokolla.de/, tucan.ai/de/preise → https://tucan.ai/de/, tldv.io → https://tldv.io/de/. */
export function countryHomeOf(website: string, country: string): string | null {
  if (onCountryDomain(website, country)) return mainSite(website);
  if (countryVersion(website, country)) {
    const u = new URL(website);
    return `${u.origin}/${u.pathname.split("/").filter(Boolean)[0]}/`;
  }
  return countryPathVersion("", website, country);
}

/** Addresses to try for the country's pricing page when no link to it is found: {country home}preise, {country home}pricing. */
export function guessedPricingPages(countryHome: string, country: string): string[] {
  const tld = countryTld(country);
  const words = (tld && PRICING_WORDS[tld]) || ["pricing"];
  const home = countryHome.endsWith("/") ? countryHome : `${countryHome}/`;
  return words.map((w) => `${home}${w}`);
}

/** A company name without legal suffixes: "Sembly AI GmbH" → "Sembly AI". */
export function plainName(name: string): string {
  return name.replace(/\b(se|ag|gmbh|inc|ltd|llc|plc|group|co)\b\.?/gi, "").replace(/\s+/g, " ").trim() || name;
}

/** Lower-case letters and digits of the plain name, for matching addresses: "Sembly AI" → "semblyai". */
export function brandKey(name: string): string {
  return plainName(name).toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * The parts of a company's name that can each name it: "Tandem Health (Eterno)" →
 * tandemhealth, eterno; "Eterno by Tandem Health" → eterno, tandemhealth.
 */
function nameParts(name: string): string[] {
  return name
    .split(/[()/]|\s(?:by|von|de|di|door|and|und|with|mit)\s|\s[–-]\s/i)
    .map(brandKey)
    .filter((k) => k.length >= 3);
}

/**
 * Whether a name from the second list is a company already listed under another
 * name: one name part contains the other ("Vivalyn Labs MedScribe" and "MedScribe").
 * The shorter part needs five letters, so "Fin" never matches "Fintech Bot". The
 * very same name is not a repeat here: the lists are merged and keep its sources.
 */
export function repeatsListed(name: string, listed: readonly string[]): boolean {
  const key = brandKey(name);
  const parts = nameParts(name);
  return listed.some((other) => {
    if (brandKey(other) === key) return false;
    return nameParts(other).some((a) =>
      parts.some((b) => {
        const [short, long] = a.length <= b.length ? [a, b] : [b, a];
        return short.length >= 5 && long.includes(short);
      }),
    );
  });
}

/** A model call that did not answer in time, after its retries (the model client names it TimeoutError). */
export function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === "TimeoutError";
}

/** A pricing page shorter than this was probably drawn by JavaScript: its HTML's price data is read too. */
const OFFERS_BELOW_CHARS = 2_000;

const CURRENCY_MARK: Record<string, RegExp> = {
  EUR: /€|\bEUR\b/,
  GBP: /£|\bGBP\b/,
  USD: /\$|\bUSD\b/,
  JPY: /¥|\bJPY\b/,
  INR: /₹|\bINR\b/,
};

/** Whether a page's text shows any amount sign or code of the currency ("€" or "EUR"). */
export function showsCurrency(text: string, currency: string): boolean {
  return (CURRENCY_MARK[currency] ?? new RegExp(`\\b${currency}\\b`)).test(text);
}

/** The name part of a site's address: "https://www.protokolla.de/preise" → "protokolla". */
export function brandLabel(url: string): string {
  return siteOf(url).split(".")[0].replace(/[^a-z0-9]/g, "");
}

/** Words that mark a discount, voucher or saving rather than a price. */
const DISCOUNT = /(rabatt|discount|gutschein|voucher|coupon|\bspare\b|\bsparen\b|\bsave\b|% off|\boff your\b|ermäßigung|réduction|remise|descuento)/i;

/**
 * The model often puts a plan's heading in front of its price ("Team\n\n€33/seat/mo.") while the
 * page has a line of text between them, so the quote is not on the page as written. Returns the
 * quote without that first line when the rest is on the page and the plan's name is shortly before
 * it; null otherwise. Nothing is added: the stored quote is the page's own words.
 */
export function quoteAfterPlanHeading(plan: string, quote: string, pageText: string): string | null {
  const squash = (s: string) => normaliseForQuote(s).replace(/[^\p{L}\p{N}]/gu, "");
  const [first, ...rest] = quote.trim().split("\n");
  const heading = squash(first);
  if (!heading || heading !== squash(plan) || rest.length === 0) return null;
  const matched = matchQuote(rest.join("\n"), pageText);
  if (!matched) return null;
  const page = squash(pageText);
  const at = page.indexOf(squash(matched.replace(/\s*…$/, "")).slice(0, 30));
  if (at === -1) return null;
  return page.slice(Math.max(0, at - 300), at).includes(heading) ? matched : null;
}

/** Which prices come first, and how a price per seat is given; for both steps that read prices. */
export const PRICE_ORDER_RULES =
  "List the main plans or packages a customer subscribes to first (also when the product is one part of what a plan includes), then add-ons and usage fees if there is room. " +
  "A price per user or seat per month is per_month (name the seat in the plan); per_unit is only for a price per item or use with no time period. ";

/**
 * A price per month as pricing pages write it ("/mo", "/Monat", "per maand", "pro Monat"). "Billed monthly"
 * alone does not count: a fee per conversation can be billed monthly and still be a price per use.
 */
const PER_MONTH = /\/\s*(mo|mon|month|monat|mois|mes|mese|maand|mnd)\b|\b(per|a|pro|par|al|por|each)\s+(month|monat|mois|mes|mese|maand)\b/i;

/**
 * A price the model gave as per_unit while its quote states a month ("€33/seat/mo.") is per
 * month per seat: the period is taken from the quote, so the same price is not read two ways.
 */
export function periodFromQuote<P extends { period: z.infer<typeof priceItem>["period"]; quote: string }>(p: P): P {
  return p.period === "per_unit" && PER_MONTH.test(p.quote) ? { ...p, period: "per_month" } : p;
}

/** A price fact, only if its quote states the amount and is not a discount (code checks, not prompt rules). */
function priceFact(evidence: Evidence, company: string, p: z.infer<typeof priceItem>, sourceId: string) {
  const text = evidence.textOf(sourceId);
  if (text !== undefined && matchQuote(p.quote, text) === null) {
    const rest = quoteAfterPlanHeading(p.plan, p.quote, text);
    if (rest) p = { ...p, quote: rest };
  }
  if (DISCOUNT.test(p.quote) || DISCOUNT.test(p.plan)) {
    evidence.note(`"${company}: ${p.plan}": its quote describes a discount or voucher, not a price, so it was left out.`);
    return null;
  }
  if (!amountInQuote(p.amount, p.quote)) {
    evidence.note(`"${company}: ${p.plan} costs ${p.amount} ${p.currency}": the amount is not in its quote, so it was left out.`);
    return null;
  }
  return evidence.fact(`${company}: ${p.plan} costs ${p.amount} ${p.currency}`, sourceId, p.quote);
}

// ------------------------------------------------------------ the graph

export function buildMarketGraph(deps: AgentDeps, checkpointer?: BaseCheckpointSaver) {
  const now = deps.now ?? (() => new Date());

  const plan = guarded<S>(async (state) => {
    const { product, country } = state.input;
    const answer = await deps.model.structured(
      "plan_searches",
      planSchema,
      system(
        "Write 3 to 5 web search queries that find companies selling this product to customers in this country. Include the country name or language where it helps. " +
          "Also list up to 5 other names the same kind of product goes by, as buyers in this country and the makers' own websites call it, in English and in the country's language " +
          '(for example "AI medical scribe", "ambient clinical documentation" and "KI-Arztbrief" for AI transcription for doctors in Germany). Only names for this kind of product, not a wider field. ' +
          'And write one search query in the country\'s language that finds articles comparing such products there (for example "KI Arztbrief Software Vergleich").',
      ),
      `Product: ${product}\nCountry: ${country}`,
    );
    const otherNames = cleanOtherNames(answer.otherNames, product);
    // Three fixed searches in every run, so runs for the same input start from the same results.
    // "best …" finds comparison articles, which name the well-known players as well as local ones;
    // the one without the country finds the large international vendors that local results leave out.
    // Then the comparison search in the country's language, where local companies are named.
    const queries = [`${product} ${country}`, `best ${product} ${country}`, `best ${product} software`];
    for (const q of [answer.comparisonQuery, ...answer.queries].map((x) => x.trim())) {
      if (queries.length >= 6) break;
      if (q.length >= 3 && !queries.some((x) => x.toLowerCase() === q.toLowerCase())) queries.push(q);
    }
    const localQuery = answer.comparisonQuery.trim().length >= 3 ? answer.comparisonQuery.trim() : null;
    return { queries, otherNames, localQuery };
  });

  const findCandidates = guarded<S>(async (state) => {
    const { product, country } = state.input;
    const results: { ref: string; title: string; url: string; snippet: string; local: boolean }[] = [];
    const code = countryCode(country);
    for (const query of state.queries) {
      // A search that names the country finds companies that sell there; the global one finds big names that may not.
      // The search in the country's language counts as one for the country, though it may not name it.
      const local = query.toLowerCase().includes(country.trim().toLowerCase()) || query === state.localQuery;
      try {
        // A search for the country asks for that country's results (Serper and Firecrawl rank by it), so a query in
        // its language does not get another country's results; the global one stays global.
        const found = await deps.sources.search(query, { kind: "web", limit: 8, ...(local && code ? { country: code } : {}) });
        for (const r of found.value) {
          const seen = results.find((x) => x.url === r.url);
          if (seen) seen.local ||= local;
          else results.push({ ref: `R${results.length + 1}`, ...r, local });
        }
      } catch (error) {
        if ((error as Error).name === "LimitReachedError") throw error;
        // One failed query does not stop the search; the others may still find companies.
      }
    }
    // Comparison articles ("best …", "top 10 …", "Vergleich") name the well-known players
    // that search snippets often leave out. Read up to three, local ones first (pickArticles).
    const articles: string[] = [];
    const articleRefs: string[] = [];
    for (const r of pickArticles(results, MAX_ARTICLES)) {
      try {
        const page = (await deps.sources.readPage(r.url)).value;
        articles.push(wrapUntrusted(r.ref, { ...page, text: page.text.slice(0, ARTICLE_CHARS) }));
        articleRefs.push(r.ref);
      } catch (error) {
        if ((error as Error).name === "LimitReachedError") break;
        // An article that cannot be read is skipped; its snippet is still used.
      }
    }
    const found = [formatResults(results), ...articles].join("\n\n");
    const answer = await deps.model.structured(
      "find_candidates",
      candidatesSchema,
      system(
        `From these search results and articles, list companies that appear to sell "${product}" to customers in ${country}. ` +
          "Only companies a result or article names; include well-known international companies an article names, not only local ones. " +
          `List up to 16, the ones most often named first. The product may go by other names (for example "AI notetaker" for an AI meeting assistant).${alsoCalled(state.otherNames)} ` +
          CANDIDATE_RULES,
      ),
      found,
    );
    // The first list fills up with the big international names; companies the same
    // results and articles name only once are left out (Tucan.ai in one snippet, Heidi
    // in one article). A second list asks for those, one source at a time: each article
    // on its own, then the search results on their own, as a short text is read more
    // closely than all of them together. Model calls only; no searches or page reads.
    const alreadyListed = `ALREADY LISTED: ${JSON.stringify(answer.companies.map((c) => c.name))}`;
    const moreFrom = async (text: string): Promise<typeof answer.companies> => {
      try {
        const reply = await deps.model.structured(
          "find_more_candidates",
          moreCandidatesSchema,
          system(
            `This text was read for companies that sell "${product}" to customers in ${country}. ` +
              "The companies under ALREADY LISTED were found. List up to 10 other companies this text names that appear to sell it there, " +
              `companies based in ${country} or focused on it first, also those it names only once. Never repeat a company already listed. Only companies the text names.${alsoCalled(state.otherNames)} ` +
              CANDIDATE_RULES,
          ),
          `${alreadyListed}\n\n${text}`,
        );
        return reply.companies;
      } catch (error) {
        if ((error as Error).name === "LimitReachedError") throw error;
        return []; // the other sources and the first list are enough to go on
      }
    };
    let more = (await Promise.all([...articles, formatResults(results)].map(moreFrom))).flat();
    // The second list often names a listed company again under another name
    // ("Eterno by Tandem Health"), and two sources the same one; such a repeat would take one of the checks.
    const listed = answer.companies.map((c) => c.name);
    more = more.filter((c) => {
      if (repeatsListed(c.name, listed)) return false;
      listed.push(c.name);
      return true;
    });
    const refs = results.map((r) => r.ref);
    const localRefs = results.filter((r) => r.local).map((r) => r.ref);
    const urlOf = (ref: string) => results.find((r) => r.ref === ref)?.url;
    // All of them: verify checks the first MAX_CHECKED and lists the rest as not checked.
    return { pending: rankCandidates([...answer.companies, ...more], refs, localRefs, urlOf, articleRefs) };
  });

  /**
   * The company's website for this country, from a search for the company and
   * the country. Order of preference: a site named exactly after the brand on
   * the country's domain (protokolla.de), then one named after the brand on
   * any domain (protokolla.com), then one whose address contains the name
   * (protokollagroup.com). Results whose title or snippet mention the product
   * come first, so a namesake (nablacosmetics.com for Nabla) is not taken; when
   * none does, one more search with the product finds the right company.
   * Null when no result about the product is on the brand's site: a namesake
   * (watermelon.org for Watermelon) is never taken.
   */
  const countrySite = async (name: string, country: string, product: string, otherNames: readonly string[] = []): Promise<string | null> => {
    const plain = plainName(name);
    const brand = brandKey(name);
    if (brand.length < 3) return null;
    const pick = (results: { url: string; title: string; snippet: string }[]) => {
      const usable = results.filter((r) => !NOT_LISTED.test(r.url));
      const exact = usable.filter((r) => brandVariants(name).includes(brandLabel(r.url)) || brandLabel(r.url) === firstWordBrand(name));
      return exact.find((r) => onCountryDomain(r.url, country)) ?? exact[0] ?? usable.find((r) => siteOfBrand(r.url, name));
    };
    const about = (r: { title: string; snippet: string }) => mentionsProduct(`${r.title} ${r.snippet}`, product, otherNames);
    const found = (await deps.sources.search(`${plain} ${country}`, { kind: "web", limit: 5 })).value;
    let hit = pick(found.filter(about));
    if (!hit) {
      const again = (await deps.sources.search(`${plain} ${product}`, { kind: "web", limit: 5 })).value;
      hit = pick(again.filter(about));
    }
    return hit ? mainSite(hit.url) : null;
  };

  /** Reads a website and asks the model whether the company sells the product in the country. */
  /**
   * The "sells to customers in this country" fact, checked by code:
   * 1. a quote that is only about hosting or data storage is refused, and the
   *    model gets one more chance to find a quote that shows selling there;
   * 2. failing that, a version of the site for the country (an address such as
   *    tucan.ai/de/ or protokolla.de) counts, with the address as its evidence.
   */
  const countryFact = async (
    candidate: Candidate,
    page: PageContent,
    sourceId: string,
    claim: z.infer<typeof claimSchema>,
    evidence: Evidence,
    input: { product: string; country: string },
  ) => {
    const { country } = input;
    const text = `${candidate.name} sells to customers in ${country}`;
    let quote = claim.answer === "yes" ? claim.quote : null;
    // A usable quote names the country and is about more than data hosting.
    const usable = (q: string) => namesCountry(q, country) && !onlyAboutHosting(q);
    if (quote && !usable(quote)) {
      const why = onlyAboutHosting(quote) ? "is about data hosting, not selling there" : `does not mention ${country}`;
      evidence.note(`"${text}": the quote ("${quote.slice(0, 60)}") ${why}, so a better quote was asked for.`);
      const again = await deps.model.structured(
        "verify_country_again",
        claimSchema,
        system(
          `Your quote for whether ${candidate.name} sells to customers in ${country} ${why}. ` +
            `Give another quote from the page that names ${country} and shows customers there can buy it, or answer no. Servers, hosting or data storage do not count.`,
        ),
        wrapUntrusted(sourceId, page),
      );
      quote = again.answer === "yes" && usable(again.quote) ? again.quote : null;
    }
    const fromQuote = quote ? evidence.fact(text, sourceId, quote) : null;
    if (fromQuote) return fromQuote;
    const address = page.finalUrl || page.url;
    if (countryVersion(address, country)) {
      // Written by code from the address itself, so there is no page text to search.
      return evidence.fact(`${candidate.name} has a version of its website for ${country}`, sourceId, `Website address: ${address}`, null, true);
    }
    // 3. The legal notice (Impressum, imprint) gives the company's registered address.
    // The link is often in the page footer, which page reading leaves out, so the
    // main page's own HTML is checked for it (free). Only when that HTML cannot be
    // downloaded are the usual addresses guessed; a site whose footer has no such
    // link usually has no such page (most failed page reads were these guesses).
    const origin = new URL(address).origin;
    let found = legalNoticeUrl(page.text, address);
    let footerChecked = false;
    if (!found && deps.sources.pageLinks) {
      try {
        found = legalNoticeLink((await deps.sources.pageLinks(`${origin}/`)).value, address);
        footerChecked = true;
      } catch (error) {
        if ((error as Error).name === "LimitReachedError") throw error;
        // The main page's HTML could not be read: guess the usual addresses below.
      }
    }
    const tries = found ? [found] : footerChecked ? [] : [`${origin}/impressum`, `${origin}/imprint`];
    let legal: PageContent | null = null;
    for (const url of tries) {
      try {
        // Guessed addresses may not exist: try the free direct download first.
        const read = (await deps.sources.readPage(url, { preferDirect: !found })).value;
        if (sameSite(read.finalUrl || read.url, address) && read.text.trim().length > 50) {
          legal = read;
          break;
        }
      } catch (error) {
        if ((error as Error).name === "LimitReachedError") throw error;
        // Not there: try the next address.
      }
    }
    if (!legal) return null;
    const legalId = evidence.addSource(
      { url: legal.finalUrl || legal.url, title: legal.title || `${candidate.name} legal notice`, text: legal.text, archived: legal.archived },
      { type: "company_site", official: true },
    );
    const based = await deps.model.structured(
      "verify_country_legal",
      claimSchema,
      system(
        `This is the legal notice of ${candidate.name}. Is the company registered or based in ${country}? ` +
          `Answer yes only with a quote of the company name and address lines that show ${country} (in the page's own language, with the postcode and town), else no.`,
      ),
      wrapUntrusted(legalId, legal),
    );
    return based.answer === "yes" && legalAddressIn(based.quote, country)
      ? evidence.fact(`${candidate.name} is based in ${country} (legal notice)`, legalId, based.quote)
      : null;
  };

  const checkSite = async (candidate: Candidate, website: string, evidence: Evidence, input: { product: string; country: string }, otherNames: readonly string[] = []) => {
    const { product, country } = input;
    let page;
    try {
      page = (await deps.sources.readPage(website)).value;
    } catch (error) {
      if ((error as Error).name === "LimitReachedError") throw error;
      return null;
    }
    // A directory or a search provider's company profile (tavily.com/knowledge/…) is never the company's own site.
    const official = sameSite(page.finalUrl || page.url, website) && !NOT_LISTED.test(page.finalUrl || page.url);
    const sourceId = evidence.addSource(
      { url: page.finalUrl || page.url, title: page.title || candidate.name, text: page.text, archived: page.archived },
      { type: "company_site", official },
    );
    const answer = await deps.model.structured(
      "verify_competitor",
      verifySchema,
      system(
        `Decide from this company's own website whether ${candidate.name} sells "${product}", and whether it sells to customers in ${country}. ` +
          "Answer yes only with a quote from the page that shows it. " +
          `For sellsProduct the quote must show "${product}" or the same kind of product under another name, in any language (for example "AI notetaker" or "meeting transcription and summaries" for an AI meeting assistant).${alsoCalled(otherNames)} ` +
          "A product for a different job (for example a general chatbot when the product is an AI meeting assistant, or speech-to-text for developers when it is a tool for doctors) is no. " +
          `For sellsInCountry the quote must show that customers in ${country} can buy it: for example a version of the site for ${country}, prices in its currency, "available in ${country}", customers or an office there. ` +
          `Servers, data hosting or data storage in ${country} alone are not enough, and neither is a company based in another country. ` +
          "If the page shows prices for this product, list them with quotes. A price is what a customer pays for the product; discounts, vouchers, savings and shipping fees are not prices, so leave them out. " +
          PRICE_ORDER_RULES +
          "If the page links to a pricing or plans page on the same site, give that URL as pricingUrl.",
      ),
      wrapUntrusted(sourceId, page),
    );
    const sellsProduct =
      answer.sellsProduct.answer === "yes" ? evidence.fact(`${candidate.name} sells ${product}`, sourceId, answer.sellsProduct.quote) : null;
    const sellsInCountry = await countryFact(candidate, page, sourceId, answer.sellsInCountry, evidence, input);
    // The page must mention the company, so a guessed address that belongs to someone else is not accepted.
    const mentionsCompany = page.text.toLowerCase().replace(/[^a-z0-9]/g, "").includes(brandKey(candidate.name));
    return { page, website, official, sourceId, answer, sellsProduct, sellsInCountry, mentionsCompany };
  };

  const verify = guarded<S>(async (state) => {
    const { product, country } = state.input;
    const evidence = new Evidence(state.evidence, now);
    const competitors = [...state.competitors];
    const hints = [...state.priceHints];
    const prices = [...state.prices];
    const remaining = [...state.pending];
    let nextId = competitors.length;

    const drop = (c: Candidate, reason: string) =>
      competitors.push({
        id: `C${++nextId}`,
        name: c.name,
        website: c.website,
        included: false,
        droppedReason: reason,
        sellsProduct: null,
        sellsInCountry: null,
      });

    // Candidates from the search stop at MAX_KEPT confirmed; companies added at the review are all checked.
    const fromSearch = state.competitors.length === 0;
    let kept = 0;
    let checkedCount = 0;
    /** True while the run has room for one more candidate after the first MAX_KEPT checked. */
    const roomForExtra = async () => {
      if (!deps.budget) return false;
      const used = await deps.budget.spend();
      const l = deps.budget.limits;
      return used.activeMs < l.activeMs * EXTRA_TIME_SHARE && used.searches <= l.searches - EXTRA_RESERVE && used.pageReads <= l.pageReads - EXTRA_RESERVE;
    };

    // Companies below the first MAX_CHECKED are not checked, but listed, so none disappears without a trace.
    const lower = fromSearch ? remaining.splice(MAX_CHECKED) : [];
    let limitHit: string | null = null;
    try {
      while (remaining.length > 0) {
        if (fromSearch && kept >= MAX_KEPT) {
          for (const c of remaining.splice(0)) drop(c, `Not checked: ${MAX_KEPT} companies were already confirmed.`);
          break;
        }
        if (fromSearch && checkedCount >= MAX_KEPT && !(await roomForExtra())) {
          for (const c of remaining.splice(0)) drop(c, "Not checked: time and searches were kept for prices and market figures.");
          break;
        }
        checkedCount++;
        const candidate = remaining[0];
        // The model sometimes hangs on one company's page, even after its retries. Only that
        // company is then left out; the run goes on with the others.
        try {
          // In order: the company's own site from the results that named it (no search needed), its site
          // for this country from a search (protokolla.de), the website the model read in the results,
          // and last a search for its official website. Each must be on the brand's own address.
          // The country's domain or path is tried later in any case (checkSite below).
          const names = state.otherNames;
          let website = candidate.site ?? (await countrySite(candidate.name, country, product, names));
          if (!website && candidate.website && siteOfBrand(candidate.website, candidate.name)) website = candidate.website;
          if (!website) {
            const found = await deps.sources.search(`${candidate.name} ${product} official website`, { kind: "web", limit: 5 });
            const own = found.value.find((r) => !NOT_LISTED.test(r.url) && siteOfBrand(r.url, candidate.name));
            website = own ? mainSite(own.url) : null;
          }
          // A product sold under its own name by a larger company (Dragon Copilot by Microsoft) has no site of
          // its own: its page on the maker's site counts, but only when that page names the product (below).
          let onMakerSite = false;
          if (!website && candidate.maker) {
            const found = await deps.sources.search(`${candidate.maker} ${plainName(candidate.name)}`, { kind: "web", limit: 5 });
            website = makerProductPage(found.value, candidate.name, candidate.maker);
            onMakerSite = website !== null;
          }
          if (!website) {
            drop(candidate, "No website could be found for this company.");
            remaining.shift();
            continue;
          }
          let checked = await checkSite(candidate, website, evidence, state.input, names);
          // The maker's page must name the product, so a page about the maker's other products is not taken.
          if (checked && onMakerSite && !checked.mentionsCompany) checked = { ...checked, official: false };
          // On a global site (protokolla.com) the country may not show. Try the country's own domain once (protokolla.de).
          const passes = (c: NonNullable<typeof checked>) => Boolean(c.sellsProduct && c.sellsInCountry && c.official);
          const guess = countryTld(country) && !onMakerSite ? `https://${brandLabel(website)}.${countryTld(country)}/` : null;
          if ((!checked || !passes(checked)) && guess && !onCountryDomain(website, country) && brandLabel(website).length >= 3) {
            const second = await checkSite(candidate, guess, evidence, state.input, names);
            // A guessed address must also mention the company, so a site owned by someone else is not accepted.
            if (second && passes(second) && second.mentionsCompany) checked = second;
          }
          // Many companies keep their country offer under a path (tldv.io/de/, watermelon.ai/nl/), while the
          // main page is in English and does not show it. Read that version once before leaving the company out.
          const pathVersion = checked && !passes(checked) && checked.official ? countryPathVersion(checked.page.text, checked.page.finalUrl || checked.website, country) : null;
          if (checked && pathVersion) {
            const third = await checkSite(candidate, pathVersion, evidence, state.input, names);
            if (third && passes(third) && third.mentionsCompany) checked = third;
          }
          if (!checked) {
            drop({ ...candidate, website }, "Its website could not be read.");
            remaining.shift();
            continue;
          }
          const { page, official, sourceId, answer, sellsProduct, sellsInCountry } = checked;
          website = checked.website;
          const included = passes(checked);
          if (included) kept++;
          const id = `C${++nextId}`;
          competitors.push({
            id,
            name: candidate.name,
            website: page.finalUrl || website,
            included,
            droppedReason: included
              ? null
              : !official
                ? "The page that was read is not the company's own website."
                : answer.reasonIfNot?.trim() ||
                  (!sellsProduct
                    ? `Its website does not show that it sells ${product}.`
                    : `Its website does not show that it sells in ${country}.`),
            sellsProduct: included ? sellsProduct : null,
            sellsInCountry: included ? sellsInCountry : null,
          });
          if (included) {
            const local = countryCurrency(country);
            for (const p of answer.prices.map(periodFromQuote)) {
              // A price in another currency is usually from the site's international version: the country's own is looked for later.
              if (local && p.currency !== local) continue;
              const fact = priceFact(evidence, candidate.name, p, sourceId);
              if (fact)
                prices.push({
                  competitorId: id,
                  plan: p.plan,
                  status: "found",
                  amount: p.amount,
                  currency: p.currency,
                  period: p.period,
                  fact,
                });
            }
            const pricingUrl = answer.pricingUrl && sameSite(answer.pricingUrl, website) ? answer.pricingUrl : null;
            hints.push({ competitorId: id, pricingUrl });
          }
          remaining.shift();
        } catch (error) {
          if (!isTimeout(error)) throw error;
          drop(candidate, "Not checked: the model did not answer in time.");
          remaining.shift();
        }
      }
    } catch (error) {
      if ((error as Error).name !== "LimitReachedError") throw error;
      // Keep the companies already checked; list the rest as not checked.
      limitHit = (error as Error).message;
      const why = (error as { limit?: string }).limit === "stopped" ? "Not checked: you stopped the run first." : "Not checked: the run reached a limit first.";
      for (const c of remaining) drop(c, why);
    }
    for (const c of lower) drop(c, `Not checked: lower in the list than the first ${MAX_CHECKED}.`);
    return { competitors, priceHints: hints, prices, pending: [], evidence: evidence.snapshot(), ...(limitHit ? { limitHit } : {}) };
  });

  const review = async (state: S): Promise<Partial<S>> => {
    if (state.cancelled) return {};
    const decision = interrupt<MarketReviewRequest, MarketReviewDecision>({
      kind: "review",
      mode: "market",
      product: state.input.product,
      country: state.input.country,
      competitors: state.competitors.map((c) => ({
        id: c.id,
        name: c.name,
        website: c.website,
        included: c.included,
        reason: c.droppedReason,
        evidence: [c.sellsProduct?.quote, c.sellsInCountry?.quote].filter((q): q is string => Boolean(q)),
      })),
      limitHit: state.limitHit,
    });
    if (decision?.action === "cancel") return { cancelled: true };
    const remove = new Set(decision?.remove ?? []);
    const competitors = state.competitors.map((c) =>
      remove.has(c.id) && c.included
        ? { ...c, included: false, droppedReason: "Removed at your review.", sellsProduct: null, sellsInCountry: null }
        : c,
    );
    return {
      competitors,
      prices: state.prices.filter((p) => !remove.has(p.competitorId)),
      priceHints: state.priceHints.filter((h) => !remove.has(h.competitorId)),
      pending: (decision?.add ?? [])
        .filter((a) => a.name?.trim())
        .map((a) => ({ name: a.name.trim(), website: a.website?.trim() || null })),
    };
  };

  const readPrices = guarded<S>(async (state) => {
    const evidence = new Evidence(state.evidence, now);
    const prices = [...state.prices];
    let limitHit: string | null = null;
    let siteSearches = 0;
    const local = countryCurrency(state.input.country);
    /** Prices in another currency: kept only when the company shows none in the country's own. */
    const foreign: typeof prices = [];
    const found = (id: string) => prices.some((p) => p.competitorId === id && p.status === "found");
    const alreadyRead = new Set(state.evidence.sources.map((s) => s.url));
    /** Companies whose own pricing page says to ask for the price, with that sentence as a fact. */
    const onRequest = new Map<string, NonNullable<(typeof prices)[number]["fact"]>>();
    /** Pages read for prices in this step (an earlier step may have read a page for something else). */
    const readForPrices = new Set<string>();
    /** The other companies in the run, for telling whose price a page states. */
    const otherNames = (competitor: Competitor) => state.competitors.filter((c) => c.id !== competitor.id).map((c) => c.name);

    /**
     * Reads one page of the competitor's own site and keeps the prices it states.
     * `checkOwner` is for pages found by searching the site (blog posts, FAQs): such a
     * page can compare other companies' prices, so each price must belong to this company.
     */
    const readPricePage = async (competitor: Competitor, url: string, checkOwner = false) => {
      readForPrices.add(url);
      const read = (await deps.sources.readPage(url)).value;
      alreadyRead.add(url);
      if (!competitor.website || !sameSite(read.finalUrl || read.url, competitor.website)) return;
      // Plan cards drawn by JavaScript can reach the readers nearly empty (tldv.io/de/pricing: 155
      // characters) or in another currency, while the page's HTML states its prices for search
      // engines. Those are added to the page's text as lines, so a price read from them has a quote.
      let page = read;
      if (deps.sources.pageOffers && (read.text.length < OFFERS_BELOW_CHARS || (local && !showsCurrency(read.text, local)))) {
        try {
          page = { ...read, text: read.text + offersText((await deps.sources.pageOffers(read.finalUrl || url)).value) };
        } catch (error) {
          if ((error as Error).name === "LimitReachedError") throw error;
          // No such data: the page's text is read as it is.
        }
      }
      const sourceId = evidence.addSource(
        { url: page.finalUrl || page.url, title: page.title || `${competitor.name} prices`, text: page.text, archived: page.archived },
        { type: "company_site", official: true },
      );
      const answer = await deps.model.structured(
        "read_prices",
        pricesSchema,
        system(
          `List the prices this page shows for ${competitor.name}'s own "${state.input.product}", each with a quote. If it shows none, return an empty list. ` +
            "If the page compares other companies' prices, leave those out. " +
            "Copy each quote in one piece, exactly as the page writes it, with the amount in it. " +
            "A price is what a customer pays for the product; discounts, vouchers, savings and shipping fees are not prices, so leave them out. " +
            PRICE_ORDER_RULES +
            'If the page shows no amount for it but says the price is given on request (contact sales, request a quote, book a demo for pricing, "Preis auf Anfrage"), ' +
            "copy that sentence word for word in onRequest; otherwise onRequest is null.",
        ),
        wrapUntrusted(sourceId, page),
      );
      // Only the company's own pricing page can say its price is on request (a blog post found by a search may mean another company).
      if (answer.onRequest?.trim() && answer.prices.length === 0 && !checkOwner && !onRequest.has(competitor.id) && talksAboutPrice(answer.onRequest)) {
        const fact = evidence.fact(`${competitor.name}: price on request`, sourceId, answer.onRequest);
        if (fact) onRequest.set(competitor.id, fact);
      }
      for (const p of answer.prices.map(periodFromQuote)) {
        if (checkOwner && !priceBelongsTo(competitor.name, p.plan, p.quote, page.text, otherNames(competitor))) {
          evidence.note(`"${competitor.name}: ${p.plan}": the price on ${hostOf(url)} may belong to another company, so it was left out.`);
          continue;
        }
        const fact = priceFact(evidence, competitor.name, p, sourceId);
        if (!fact) continue;
        const price = { competitorId: competitor.id, plan: p.plan, status: "found" as const, amount: p.amount, currency: p.currency, period: p.period, fact };
        if (local && p.currency !== local) foreign.push(price);
        else prices.push(price);
      }
      return page;
    };

    for (const competitor of state.competitors.filter((c) => c.included)) {
      if (found(competitor.id) || limitHit) continue;
      try {
        // 1. The pricing page the competitor's home page links to.
        const hint = state.priceHints.find((h) => h.competitorId === competitor.id);
        if (hint?.pricingUrl && !alreadyRead.has(hint.pricingUrl)) await readPricePage(competitor, hint.pricingUrl);
        // 1b. No price in the country's currency yet: open the site's version for the country
        //     (sally.io/de/) only to find its pricing link, without asking the model; page reading
        //     often leaves menus out, so the usual addresses (/de/preise, /de/pricing) are tried too.
        if (!found(competitor.id) && competitor.website) {
          const country = state.input.country;
          const home = countryHomeOf(competitor.website, country);
          if (home) {
            let links: string[] = [];
            try {
              const homePage = (await deps.sources.readPage(home)).value;
              if (sameSite(homePage.finalUrl || homePage.url, competitor.website)) links = pricingLinks(homePage.text, homePage.finalUrl || home, country);
            } catch (error) {
              if ((error as Error).name === "LimitReachedError") throw error;
            }
            const local = links.filter((u) => countryVersion(u, country));
            const tries = [...new Set([...local, ...guessedPricingPages(home, country)])].filter((u) => !alreadyRead.has(u)).slice(0, 2);
            for (const url of tries) {
              if (found(competitor.id)) break;
              try {
                await readPricePage(competitor, url);
              } catch (error) {
                if ((error as Error).name === "LimitReachedError") throw error;
                // That address does not exist: try the next one.
              }
            }
          }
        }
        // 1c. Only prices in another currency so far (meetjamie.ai/de/pricing in dollars): the main
        //     pricing page often shows the country's currency (meetjamie.ai/pricing in euros).
        //     Read for prices even when an earlier step read it for something else.
        if (!found(competitor.id) && competitor.website && foreign.some((p) => p.competitorId === competitor.id)) {
          const main = mainPricingPage(competitor.website);
          if (main && !readForPrices.has(main)) {
            try {
              await readPricePage(competitor, main);
            } catch (error) {
              if ((error as Error).name === "LimitReachedError") throw error;
              // No such page: go on to the site search.
            }
          }
        }
        // 2. Prices behind a form (postcode, sign-up) often also appear on other pages of the
        //    same site (plans, FAQ, "how much does it cost"). Search only that site, read up to two.
        if (!found(competitor.id) && competitor.website && siteSearches < MAX_SITE_SEARCHES) {
          siteSearches++;
          const host = hostOf(competitor.website);
          const results = await deps.sources.search(`site:${host} ${state.input.product} ${PRICE_WORDS}`, { kind: "web", limit: 5 });
          const pages = results.value
            .filter((r) => sameSite(r.url, competitor.website!) && !alreadyRead.has(r.url) && !aboutOtherProducts(r.url, competitor.name, otherNames(competitor)))
            .slice(0, 2);
          for (const r of pages) {
            if (found(competitor.id)) break;
            await readPricePage(competitor, r.url, !PRICING_PAGE.test(r.url));
          }
        }
      } catch (error) {
        if ((error as Error).name === "LimitReachedError") limitHit = (error as Error).message;
        // Any other failure: this competitor's prices are reported as not found.
      }
      if (!found(competitor.id) && foreign.some((p) => p.competitorId === competitor.id)) {
        // The company shows prices only in another currency: keep them, the currency says which.
        prices.push(...foreign.filter((p) => p.competitorId === competitor.id));
        evidence.note(`"${competitor.name}": no prices in ${local} were found; its prices in another currency are shown.`);
      }
      if (!prices.some((p) => p.competitorId === competitor.id && p.status === "found")) {
        const asked = onRequest.get(competitor.id) ?? null;
        prices.push({
          competitorId: competitor.id,
          plan: "Prices",
          status: asked ? "on_request" : "not_found",
          amount: null,
          currency: null,
          period: null,
          fact: asked,
        });
      }
    }
    return { prices, evidence: evidence.snapshot(), ...(limitHit ? { limitHit } : {}) };
  });

  const marketResearch = guarded<S>(async (state) => {
    const { product, country } = state.input;
    const evidence = new Evidence(state.evidence, now);
    const results: { ref: string; title: string; url: string; snippet: string; published: string | null; kind: "web" | "news" }[] = [];
    const searches: [string, "web" | "news"][] = [
      [`${product} market size ${country}`, "web"],
      [`${product} ${country} market trend`, "news"],
    ];
    for (const [query, kind] of searches) {
      try {
        const found = await deps.sources.search(query, { kind, limit: 5 });
        for (const r of found.value) {
          if (!results.some((x) => x.url === r.url)) results.push({ ref: `R${results.length + 1}`, ...r, kind });
        }
      } catch (error) {
        if ((error as Error).name === "LimitReachedError") throw error;
      }
    }
    if (results.length === 0) return {};
    const answer = await deps.model.structured(
      "market_figures",
      marketSchema,
      system(
        `From these results, take market size figures and recent trends for "${product}" in ${country}. ` +
          "Each needs a quote from the result's snippet. Market sizes are estimates published by others; copy the number and unit as written. " +
          `For each figure also say what it is about. ${FIGURE_QUESTIONS} ` +
          "When a trend's quote states a market share or growth rate in percent, also give it as figure: a label of a few words " +
          'saying what the percentage is (e.g. "North America share", "Yearly growth"), the number as written and the year the quote ' +
          "states for it (else null), and in otherYears the same percentage for each other year the quote states " +
          '(e.g. "from 31% in 2023 to 42.3% in 2025": value 42.3, year 2025, otherYears [{ year: 2023, value: 31 }]; else []). ' +
          "One figure per trend; null when the quote states no percentage.",
      ),
      formatResults(results),
    );
    const sourceFor = (ref: string) => {
      const r = results.find((x) => x.ref === ref);
      return r
        ? evidence.addSource(
            {
              url: r.url,
              title: r.title,
              text: `${r.title}
${r.snippet}`,
            },
            { type: r.kind === "news" ? "news" : "web_page", official: false, publishedAt: r.published },
          )
        : null;
    };
    const marketFigures = [...state.marketFigures];
    for (const f of answer.figures) {
      // A figure for another product or place, or an old one, would mislead a founder: it is left out and listed.
      const fit = relevanceOf({ product: f.product, place: f.place, year: f.year }, now().getUTCFullYear());
      if (fit === "not_relevant") {
        evidence.note(
          `"${f.label}": left out, because it is not about ${product} in ${country} (${f.product.replace("_", " ")} product, ${f.place.replace(/_/g, " ")}${f.year ? `, ${f.year}` : ""}).`,
        );
        continue;
      }
      const sourceId = sourceFor(f.resultRef);
      // The label and the amount are the model's words: their numbers must be in the quote.
      const fact = sourceId ? evidence.claimFact(`${f.label}${f.amount !== null ? `: ${f.amount} ${f.unit}` : ""}`, sourceId, f.quote) : null;
      // A year the quote does not state is left empty rather than guessed.
      const year = f.year !== null && fact && amountInQuote(f.year, fact.quote) ? f.year : null;
      // A figure that fits only partly says so in its label, e.g. "(broader market, global)".
      const label = fit === "partly" ? `${f.label}${scopeNote(f)}` : f.label;
      if (fact) marketFigures.push({ label, amount: f.amount, unit: f.unit, year, estimate: true, fact });
    }
    const trends = [...state.trends];
    for (const t of answer.trends) {
      const sourceId = sourceFor(t.resultRef);
      const fact = sourceId ? evidence.claimFact(t.claim, sourceId, t.quote) : null;
      // The figure is kept only when its percentage is in the quote (trend-figure.ts).
      const figure = fact ? checkedTrendFigure(t.figure, fact.quote) : undefined;
      if (fact) trends.push(figure ? { ...fact, figure } : fact);
    }
    return { marketFigures, trends, evidence: evidence.snapshot() };
  });

  const write = guarded<S>(async (state) => {
    const evidence = new Evidence(state.evidence, now);
    const facts = [
      ...state.competitors.flatMap((c) => [c.sellsProduct, c.sellsInCountry]),
      ...state.prices.map((p) => p.fact),
      ...state.marketFigures.map((m) => m.fact),
      ...state.trends,
    ].filter((f): f is NonNullable<typeof f> => Boolean(f));
    if (facts.length === 0) return {};
    const notFound = state.prices
      .filter((p) => p.status === "not_found")
      .map((p) => state.competitors.find((c) => c.id === p.competitorId)?.name);
    const answer = await deps.model.structured(
      "write_analysis",
      writeSchema,
      system(
        "Write a short market overview (1 to 3 points) and a SWOT for a founder entering this market. " +
          "Each point is your analysis, so it must name in basedOn the fact IDs (F1, F2, …) it rests on. Use only the facts given. " +
          "Strengths and weaknesses describe the existing competitors; opportunities and threats describe the market for a new entrant.",
      ),
      `Product: ${state.input.product}\nCountry: ${state.input.country}\n\nFacts:\n${facts.map((f) => `${f.id}: ${f.claim}`).join("\n")}` +
        (notFound.length ? `\n\nNo prices could be read for: ${notFound.join(", ")}` : ""),
    );
    const list = (items: { text: string; basedOn: string[] }[]) => items.map((i) => evidence.analysis(i.text, i.basedOn));
    return {
      overview: list(answer.overview),
      swot: {
        strengths: list(answer.strengths),
        weaknesses: list(answer.weaknesses),
        opportunities: list(answer.opportunities),
        threats: list(answer.threats),
      },
      evidence: evidence.snapshot(),
    };
  });


  /** EU-funded research projects of the report's companies, from CORDIS (code only, no model; see eu-funding.ts). */
  const euFunding = async (state: S): Promise<Partial<S>> => {
    if (state.cancelled || !euStepAllowed(state.limitHit)) return {};
    try {
      const evidence = new Evidence(state.evidence, now);
      const country = cordisCountryCode(state.input.country);
      const { section, notes } = await findEuFunding(state.competitors.filter((c) => c.included).map((c) => ({ name: c.name, website: c.website, country })), deps.sources, evidence);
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
    const draft: MarketReport = {
      schemaVersion: 1,
      mode: "market",
      runId: state.runId,
      title: reportTitle(deps.language ?? "en", state.input.product, state.input.country, true),
      createdAt: now()
        .toISOString()
        .replace(/\.\d{3}Z$/, "Z"),
      input: state.input,
      sources: state.evidence.sources,
      body: {
        overview: state.overview,
        competitors: state.competitors,
        prices: state.prices,
        marketFigures: state.marketFigures,
        trends: state.trends,
        swot: state.swot,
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
    const b = (r as MarketReport).body;
    return {
      competitors: b.competitors.filter((c) => c.included).length,
      dropped: b.competitors.filter((c) => !c.included).length,
      pricesFound: b.prices.filter((p) => p.status === "found").length,
      marketFigures: b.marketFigures.length,
      trends: b.trends.length,
      sources: r.sources.length,
    };
  };

  const graph = new StateGraph(MarketState)
    .addNode("plan", staged(deps, "plan", plan))
    .addNode("find_candidates", staged(deps, "find_candidates", findCandidates))
    .addNode("verify", staged(deps, "verify", verify))
    .addNode("review", staged(deps, "review", review))
    .addNode("read_prices", staged(deps, "read_prices", readPrices))
    .addNode("market_research", staged(deps, "market_research", marketResearch))
    .addNode("eu_funding", staged(deps, "eu_funding", euFunding))
    .addNode("write", staged(deps, "write", write))
    .addNode("finalize", staged(deps, "finalize", finalize))
    .addNode("save", staged(deps, "save", saveNode<S>(deps, counts)))
    .addEdge(START, "plan")
    .addEdge("plan", "find_candidates")
    .addEdge("find_candidates", "verify")
    .addEdge("verify", "review")
    .addConditionalEdges("review", (s: S) => (s.cancelled ? END : s.pending.length > 0 && !s.limitHit ? "verify" : "read_prices"), [
      END,
      "verify",
      "read_prices",
    ])
    .addEdge("read_prices", "market_research")
    .addEdge("market_research", "eu_funding")
    .addEdge("eu_funding", "write")
    .addEdge("write", "finalize")
    .addEdge("finalize", "save")
    .addEdge("save", END);

  return graph.compile({ checkpointer });
}

/** For logs: "protokolla.test" from a URL. */
export const siteLabel = hostOf;
