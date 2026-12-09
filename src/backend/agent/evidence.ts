import type { Analysis, Derived, Fact, Source } from "@/backend/report/schema";
import { contentHash, INVISIBLE } from "@/backend/sources/untrusted";

/**
 * The evidence a run collects: sources and the facts taken from them. IDs
 * (S1, F1, A1, D1) are given out here by code, never by the model.
 *
 * A fact is only accepted if its quote really appears in the text it was
 * taken from. Quotes that do not match are dropped and listed, so a made-up
 * quote never reaches the report.
 */

export interface IdCounters {
  S: number;
  F: number;
  A: number;
  D: number;
}

export interface EvidenceSnapshot {
  sources: Source[];
  ids: IdCounters;
  dropped: string[];
}

export const emptyEvidence = (): EvidenceSnapshot => ({ sources: [], ids: { S: 0, F: 0, A: 0, D: 0 }, dropped: [] });

/** Lower case, markdown and punctuation removed, spaces collapsed: for comparing quotes with page text. */
export function normaliseForQuote(text: string): string {
  return text
    .replace(INVISIBLE, "") // the model saw the text without them (cleanUntrusted)
    .toLowerCase()
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // markdown links → their text
    .replace(/[*_`#>|~\\]/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The quote as it should be stored, or null if it is not in the text.
 * A quote found as written is kept as written. A quote made of sentences that
 * each appear in the text, in order but not next to each other, is kept with
 * "…" between them, so it never looks as if they were adjacent.
 */
export function matchQuote(quote: string, text: string): string | null {
  if (BROKEN_ESCAPE.test(quote)) {
    const restored = restoreBrokenEscapes(quote, text);
    if (!restored) return null;
    quote = restored;
  }
  if (quoteFound(quote, text)) return quote.trim();
  const sentences = quote
    .trim()
    .replace(/(\.\.\.|…)\s*$/, "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  if (sentences.length >= 2) {
    const joined = sentences.join(" … ");
    if (quoteFound(joined, text)) return joined;
  }
  // The model sometimes runs a correct quote on into words that are not on the
  // page. Keep the longest opening part that is on the page, if it is long enough
  // to mean something, and mark the cut with "…".
  const pieces = quote.trim().split(/(?<=[.,;:!?])\s+/);
  for (let n = pieces.length - 1; n >= 1; n--) {
    const prefix = pieces.slice(0, n).join(" ").replace(/[,;:]$/, "");
    if (prefix.length >= 25 && quoteFound(prefix, text)) return `${prefix} …`;
  }
  return null;
}

/**
 * The model sometimes writes a special character (ä, €) as a broken escape: a
 * control character followed by two hex digits ("t\u0000e4gigen", "8\u001328/Monat"); one such
 * escape can also swallow the character after it ("8\u001324Monat" for "8€/Monat").
 */
const BROKEN_ESCAPE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f][0-9a-fA-F]{2}/;

/**
 * Puts the page's own characters (one or two) in place of each broken escape, when
 * the rest of the quote is on the page around it; null when it is not. The characters
 * are taken from the page, never guessed.
 */
export function restoreBrokenEscapes(quote: string, text: string): string | null {
  const parts = quote.split(new RegExp(BROKEN_ESCAPE.source, "g"));
  const squash = (s: string) => normaliseForQuote(s).replace(/\s+/g, "");
  const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = parts.map((p) => escapeRe(squash(p))).join("(.{1,2}?)");
  const hit = new RegExp(pattern).exec(normaliseForQuote(text).replace(/\s+/g, ""));
  if (!hit) return null;
  return parts.reduce((out, part, i) => out + (i > 0 ? hit[i] : "") + part, "");
}

export function quoteFound(quote: string, text: string): boolean {
  const q = normaliseForQuote(quote).replace(/^["'.…\s]+|["'.…\s]+$/g, "");
  if (q.length < 3) return false;
  // Spacing is ignored: pages often run sentences together ("Protokoll.Fertige"),
  // while a quote has normal spaces. Every other character must match.
  const t = normaliseForQuote(text).replace(/\s+/g, "");
  // A quote may skip text with an ellipsis: every part must be found, in order.
  let from = 0;
  for (const part of q.split(/\s*(?:\.\.\.|…)\s*/).map((p) => p.replace(/\s+/g, "")).filter((p) => p.length > 0)) {
    const at = t.indexOf(part, from);
    if (at === -1) return false;
    from = at + part.length;
  }
  return true;
}

/**
 * True when the number appears in the quote, written either way
 * ("49.99", "49,99", "1,200.50", "1.200,50"). Used so a price or figure
 * cannot come with a quote that does not state it.
 */
export function amountInQuote(amount: number, quote: string): boolean {
  // A broken escape ("828") is one unknown character, not the digits after it.
  const clean = quote.replace(new RegExp(BROKEN_ESCAPE.source, "g"), "§");
  const numbers = clean.match(/\d[\d.,\s]*\d|\d/g) ?? [];
  return numbers.some((raw) => {
    const text = raw.replace(/\s/g, "");
    const candidates = new Set<number>();
    candidates.add(Number(text.replace(/,/g, ""))); // 1,200.50 → 1200.50
    candidates.add(Number(text.replace(/\./g, "").replace(",", "."))); // 1.200,50 → 1200.50
    return [...candidates].some((n) => Number.isFinite(n) && Math.abs(n - amount) < 0.005);
  });
}

/** The numbers in a text: "$49.5M" → 49.5, "1,909 million" → 1909, "12%" → 12, "2026" → 2026. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d[\d.,]*/g)) {
    const raw = m[0].replace(/[.,]+$/, "");
    const before = text[m.index! - 1] ?? "";
    const rest = text.slice(m.index! + m[0].length);
    // Part of a name or code ("i2x", "Q1FY26", "2x2"): not a quantity. Unit letters
    // right after a number ("49.5M", "2bn", "5 Mio") still count as a quantity.
    if (/[a-z]/i.test(before)) continue;
    if (/^[a-z]/i.test(rest) && !/^(m|mn|b|bn|k|million|billion|thousand|mio|mrd)\b/i.test(rest)) continue;
    const english = Number(raw.replace(/,/g, ""));
    const german = Number(raw.replace(/\./g, "").replace(",", "."));
    const value = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw) || /^\d+,\d{1,2}$/.test(raw) ? german : english;
    if (Number.isFinite(value)) out.push(value);
  }
  return out;
}

/** True when every number in the claim is in the quote. */
export function numbersSupported(claim: string, quote: string): boolean {
  return numbersIn(claim).every((n) => amountInQuote(n, quote));
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** The registrable part of a host, roughly: "investors.cerence.com" → "cerence.com", "shop.co.uk" kept. */
export function siteOf(url: string): string {
  const parts = hostOf(url).split(".");
  if (parts.length <= 2) return parts.join(".");
  const secondLevel = ["co", "com", "org", "net", "gov", "ac"];
  const take = secondLevel.includes(parts[parts.length - 2]) && parts[parts.length - 1].length === 2 ? 3 : 2;
  return parts.slice(-take).join(".");
}

export function sameSite(a: string, b: string): boolean {
  const sa = siteOf(a);
  return sa !== "" && sa === siteOf(b);
}

export class Evidence {
  private readonly sources: Source[];
  private readonly ids: IdCounters;
  private readonly dropped: string[];
  /** Text read for each source in this node, for checking quotes. Not saved in state. */
  private readonly texts = new Map<string, string>();

  constructor(
    snapshot: EvidenceSnapshot,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.sources = snapshot.sources.map((s) => ({ ...s }));
    this.ids = { ...snapshot.ids };
    this.dropped = [...snapshot.dropped];
  }

  snapshot(): EvidenceSnapshot {
    return { sources: this.sources, ids: this.ids, dropped: this.dropped };
  }

  /**
   * Registers a source (once per URL) and remembers its text for quote checks. Returns its ID.
   * An Internet Archive copy links to the copy that was read; its site stays the page's own.
   */
  addSource(
    page: { url: string; title: string; text: string; archived?: { url: string } },
    opts: { type: Source["type"]; official: boolean; publishedAt?: string | null; sec?: Source["sec"] },
  ): string {
    const url = page.archived?.url ?? page.url;
    const existing = this.sources.find((s) => s.url === url);
    if (existing) {
      this.texts.set(existing.id, `${this.texts.get(existing.id) ?? ""}\n${page.title}\n${page.text}`);
      return existing.id;
    }
    const id = `S${++this.ids.S}`;
    this.sources.push({
      id,
      url,
      title: page.title.trim() || page.url,
      site: hostOf(page.url) || "unknown",
      type: opts.type,
      publishedAt: opts.publishedAt && /^\d{4}-\d{2}-\d{2}$/.test(opts.publishedAt) ? opts.publishedAt : null,
      retrievedAt: this.now()
        .toISOString()
        .replace(/\.\d{3}Z$/, "Z"),
      official: opts.official,
      contentHash: contentHash(page.text),
      sec: opts.sec ?? null,
    });
    // The model is shown the title too, so a quote may come from it.
    this.texts.set(id, `${page.title}\n${page.text}`);
    return id;
  }

  /** Text known for a source in this node (for checking quotes), if any. */
  textOf(sourceId: string): string | undefined {
    return this.texts.get(sourceId);
  }

  hasSource(sourceId: string): boolean {
    return this.sources.some((s) => s.id === sourceId);
  }

  source(sourceId: string): Source | undefined {
    return this.sources.find((s) => s.id === sourceId);
  }

  /**
   * A fact from a source, accepted only if its quote is found in that
   * source's text. `trustedQuote` is for quotes code wrote itself from
   * structured data (SEC figures), which have no page text to search.
   */
  fact(claim: string, sourceId: string, quote: string, asOf: string | null = null, trustedQuote = false): Fact | null {
    const text = this.texts.get(sourceId);
    if (!this.hasSource(sourceId)) {
      this.dropped.push(`"${claim}" cited ${sourceId}, which is not a known source.`);
      return null;
    }
    const matched = trustedQuote ? quote.trim() : text === undefined ? null : matchQuote(quote, text);
    if (matched === null) {
      const start = quote.trim().slice(0, 60);
      this.dropped.push(`"${claim}": its quote ("${start}${quote.trim().length > 60 ? "…" : ""}") was not found in ${sourceId}, so it was left out.`);
      return null;
    }
    const validDate = asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : null;
    return { kind: "fact", id: `F${++this.ids.F}`, claim: claim.trim(), sourceIds: [sourceId], quote: matched, asOf: validDate };
  }

  /**
   * A fact whose claim the model wrote: like fact(), and every number in the
   * claim must also be in the quote, so the model cannot add a figure.
   */
  claimFact(claim: string, sourceId: string, quote: string, asOf: string | null = null): Fact | null {
    const fact = this.fact(claim, sourceId, quote, asOf);
    if (fact && !numbersSupported(claim, fact.quote)) {
      const extra = numbersIn(claim).filter((n) => !amountInQuote(n, fact.quote));
      this.dropped.push(`"${claim}": its quote does not contain ${extra.join(", ")}, so it was left out.`);
      return null;
    }
    return fact;
  }

  analysis(text: string, basedOn: string[]): Analysis {
    return { kind: "analysis", id: `A${++this.ids.A}`, text: text.trim(), basedOn: [...new Set(basedOn)] };
  }

  derived(claim: string, amount: number, unit: string, formula: string, inputs: string[]): Derived {
    return { kind: "derived", id: `D${++this.ids.D}`, claim, amount, unit, formula, inputs };
  }

  note(message: string): void {
    this.dropped.push(message);
  }
}
