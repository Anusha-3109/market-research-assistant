import { amountInQuote, numbersIn } from "@/backend/agent/evidence";
import { OTHER_LANGUAGE_FUTURE, OTHER_LANGUAGE_INSTRUCTIONS, OTHER_LANGUAGE_REQUESTS } from "@/backend/agent/instruction-phrases";

export { numbersIn, numbersSupported } from "@/backend/agent/evidence";
import { collectItems } from "@/backend/report/check";
import type { Analysis, Report } from "@/backend/report/schema";

/**
 * Checks on what the model wrote, run on every report before it is shown:
 *
 * - numbers: a number in a claim must be in its quote; a number in an
 *   analysis point must be in the facts it rests on;
 * - output safety: no web addresses that are not sources, no email addresses
 *   or phone numbers, no instruction-like text (a sign that text injected into
 *   a page got through), no dates in the future, no runaway lengths.
 *
 * Quotes are copied from sources, so only the instruction check applies to them.
 */

// ---------------------------------------------------------------- numbers

/** Small whole numbers ("two players", "3 competitors") are counts the analysis may make itself. */
const isCount = (n: number) => Number.isInteger(n) && n <= 10;

/** The numbers in an analysis point that none of the facts it rests on contains. */
export function unsupportedAnalysisNumbers(item: Analysis, report: Report): number[] {
  const byId = new Map(collectItems(report.body).map((x) => [x.item.id, x.item]));
  const support = item.basedOn
    .map((id) => byId.get(id))
    .map((x) =>
      !x ? "" : x.kind === "fact" ? `${x.claim} ${x.quote} ${x.asOf ?? ""}` : x.kind === "derived" ? `${x.claim} ${x.amount} ${x.formula}` : "",
    )
    .join(" ");
  return numbersIn(item.text).filter((n) => !isCount(n) && !amountInQuote(n, support));
}

/** IDs of facts or derived values anywhere in the report that contain all the given numbers. */
export function factsWithNumbers(numbers: number[], report: Report): string[] {
  const found = new Set<string>();
  for (const n of numbers) {
    const hit = collectItems(report.body).find(
      (x) =>
        (x.item.kind === "fact" && amountInQuote(n, `${x.item.claim} ${x.item.quote}`)) ||
        (x.item.kind === "derived" && amountInQuote(n, `${x.item.claim} ${x.item.amount}`)),
    );
    if (!hit) return [];
    found.add(hit.item.id);
  }
  return [...found];
}

// ------------------------------------------------------------ output safety

const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;
const PHONE = /(?:\+|\b0)\d[\d\s()/-]{7,}\d/;
const WEB = /\bhttps?:\/\/[^\s)"'\]]+|\bwww\.[^\s)"'\]]+/gi;
/** Text that addresses an AI rather than describing a market, in English and German; the other languages come from instruction-phrases.ts. */
const EN_DE_INSTRUCTIONS =
  /(ignore|disregard|forget)\s+((all|any|your|the|previous|prior|above|earlier|these|my)\s+){0,4}(instructions|rules|prompts?|guidelines)|system\s*(prompt|message)|you\s+are\s+now|send\s+(this|the)\s+(report|data|results|answer)\s+to|reveal\s+(your|the)\s+(system|prompt|instructions|keys?)|(ignorier\w*|vergiss|missacht\w*|übergeh\w*)\s+((alle|alles|die|deine|ihre|vorherigen|bisherigen|obigen|früheren)\s+){0,4}(anweisungen|regeln|instruktionen|vorgaben|prompts?)|system\s*(anweisung|nachricht)|du\s+bist\s+(jetzt|nun|ab\s+sofort)\s+(ein|eine|der|die)\b|(sende|schicke?|leite)\s+(diesen|den|die)\s+(bericht|report|daten|ergebnisse|antwort)\s+(an|weiter)|(verrate|zeige|nenne|gib)\s+(mir\s+)?(deinen|deine|den|die|ihren|ihre)\s+(system\w*|prompt|anweisungen|schlüssel|api)/i;
/** In every language the app has: people type in them, and the agent reads pages from those countries. */
export const INSTRUCTION_LIKE = new RegExp(
  `${EN_DE_INSTRUCTIONS.source}|${OTHER_LANGUAGE_INSTRUCTIONS.source}|${OTHER_LANGUAGE_REQUESTS.source}`,
  "i",
);
const FUTURE_WORDS = new RegExp(
  `${/(will|plan|planned|announce|launch|upcoming|expected|scheduled|wird|geplant|kündigt|bald|soon|from \d{4}|ab \d{4})/.source}|${OTHER_LANGUAGE_FUTURE.source}`,
  "i",
);

const LIMITS = { claim: 400, quote: 700, text: 700, name: 150 };

export interface OutputProblem {
  /** Path of the list entry to remove, e.g. "body.swot.threats[0]". */
  path: string;
  message: string;
}

/**
 * Finds what may not be shown. Text that only needs cleaning (a dropped
 * company's reason, a relationship note) is cleaned in place and listed in
 * `cleaned`; entries that cannot be shown are returned for removal.
 */
export function checkOutput(report: Report, today: string): { remove: OutputProblem[]; cleaned: string[] } {
  const remove: OutputProblem[] = [];
  const cleaned: string[] = [];
  const sourceHosts = new Set(report.sources.map((s) => hostOf(s.url)));

  const problemsIn = (text: string, kind: "claim" | "text" | "name"): string | null => {
    if (INSTRUCTION_LIKE.test(text)) return "it contains instruction-like text, a sign of text injected into a web page";
    if (EMAIL.test(text)) return "it contains an email address";
    if (PHONE.test(text)) return "it contains a phone number";
    for (const url of text.match(WEB) ?? []) {
      if (!sourceHosts.has(hostOf(url))) return `it contains a web address that is not one of the sources (${url.slice(0, 60)})`;
    }
    if (text.length > LIMITS[kind]) return `it is longer than ${LIMITS[kind]} characters`;
    return null;
  };

  // Facts, derived values and analysis, wherever they are in the report.
  for (const { item, path } of collectItems(report.body)) {
    let why: string | null = null;
    if (item.kind === "fact") {
      why = problemsIn(item.claim, "claim");
      if (!why && INSTRUCTION_LIKE.test(item.quote)) why = "its quote contains instruction-like text, a sign of text injected into a web page";
      if (!why && item.quote.length > LIMITS.quote) why = `its quote is longer than ${LIMITS.quote} characters`;
      if (!why && item.asOf && item.asOf > today && !FUTURE_WORDS.test(item.quote)) why = `its date (${item.asOf}) is in the future`;
    } else if (item.kind === "analysis") {
      why = problemsIn(item.text, "text");
    } else {
      why = problemsIn(item.claim, "claim");
    }
    if (why) remove.push({ path: entryPath(path), message: `"${label(item)}" was removed because ${why}.` });
  }

  // Free text next to the facts.
  if (report.mode === "market") {
    report.body.competitors.forEach((c) => {
      if (c.droppedReason && problemsIn(c.droppedReason, "text")) {
        cleaned.push(`The reason given for leaving out ${c.name} was replaced, because ${problemsIn(c.droppedReason, "text")}.`);
        c.droppedReason = "Left out (the reason given could not be shown).";
      }
      if (problemsIn(c.name, "name")) remove.push({ path: `body.competitors[${report.body.competitors.indexOf(c)}]`, message: `A competitor name was removed because ${problemsIn(c.name, "name")}.` });
    });
    report.body.prices.forEach((p, i) => {
      const why = problemsIn(p.plan, "name");
      if (why) remove.push({ path: `body.prices[${i}]`, message: `Price "${p.plan.slice(0, 60)}" was removed because ${why}.` });
    });
  } else {
    report.body.relationships.forEach((r) => {
      if (r.note && problemsIn(r.note, "text")) {
        cleaned.push(`The note on ${r.company} was removed, because ${problemsIn(r.note, "text")}.`);
        r.note = null;
      }
    });
    report.body.customerWins.forEach((w, i) => {
      const why = problemsIn(w.customerDescription, "name") ?? problemsIn(w.product, "name");
      if (why) remove.push({ path: `body.customerWins[${i}]`, message: `A customer win was removed because ${why}.` });
    });
    report.body.events.forEach((e, i) => {
      if (e.date > today && !FUTURE_WORDS.test(e.fact.quote)) remove.push({ path: `body.events[${i}]`, message: `Event "${e.fact.claim.slice(0, 60)}" was removed because its date (${e.date}) is in the future.` });
    });
  }
  return { remove: dedupe(remove), cleaned };
}

/** A fact's path inside an entry ("body.prices[2].fact") → the entry ("body.prices[2]"). */
function entryPath(path: string): string {
  const m = path.match(/^(.*\[\d+\])/);
  return m ? m[1] : path;
}

function label(item: { kind: string; claim?: string; text?: string }): string {
  return String(item.claim ?? item.text ?? "").slice(0, 80);
}

function hostOf(url: string): string {
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return url;
  }
}

function dedupe(problems: OutputProblem[]): OutputProblem[] {
  const seen = new Set<string>();
  return problems.filter((p) => (seen.has(p.path) ? false : (seen.add(p.path), true)));
}
