import type { Analysis, Derived, Fact, Source } from "@/lib/report/schema";
import { contentHash } from "@/lib/sources/untrusted";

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
  const numbers = quote.match(/\d[\d.,\s]*\d|\d/g) ?? [];
  return numbers.some((raw) => {
    const text = raw.replace(/\s/g, "");
    const candidates = new Set<number>();
    candidates.add(Number(text.replace(/,/g, ""))); // 1,200.50 → 1200.50
    candidates.add(Number(text.replace(/\./g, "").replace(",", "."))); // 1.200,50 → 1200.50
    return [...candidates].some((n) => Number.isFinite(n) && Math.abs(n - amount) < 0.005);
  });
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

  /** Registers a source (once per URL) and remembers its text for quote checks. Returns its ID. */
  addSource(
    page: { url: string; title: string; text: string },
    opts: { type: Source["type"]; official: boolean; publishedAt?: string | null; sec?: Source["sec"] },
  ): string {
    const existing = this.sources.find((s) => s.url === page.url);
    if (existing) {
      this.texts.set(existing.id, `${this.texts.get(existing.id) ?? ""}\n${page.title}\n${page.text}`);
      return existing.id;
    }
    const id = `S${++this.ids.S}`;
    this.sources.push({
      id,
      url: page.url,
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
