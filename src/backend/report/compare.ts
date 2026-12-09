import { nameKey } from "@/backend/report/changes";
import type { DeepDiveReport, Fact, MarketReport, Report } from "@/backend/report/schema";

/**
 * Two reports side by side, compared in code (no model, nothing fetched).
 * Every value keeps the fact it came from, so the page cites it in its own
 * report. Currencies are never converted: price ranges are kept per currency
 * and period. Only two reports of the same mode can be compared.
 */

export type Side = "a" | "b";

export interface Named {
  name: string;
  fact: Fact | null;
}

export interface PriceRange {
  currency: string;
  period: string | null;
  min: { amount: number; plan: string; competitor: string; fact: Fact | null };
  max: { amount: number; plan: string; competitor: string; fact: Fact | null };
  plans: number;
}

export interface MarketComparison {
  mode: "market";
  competitors: { shared: { a: Named; b: Named }[]; onlyA: Named[]; onlyB: Named[] };
  prices: Record<Side, PriceRange[]>;
  figures: Record<Side, MarketReport["body"]["marketFigures"]>;
}

type Revenue = DeepDiveReport["body"]["revenue"][number];
type Relationship = DeepDiveReport["body"]["relationships"][number];

export interface DeepDiveComparison {
  mode: "deep_dive";
  /** The most recent recurring (or unknown) revenue line of each report. */
  latestRevenue: Record<Side, Revenue | null>;
  /** Companies both reports name in a relationship (with each report's own type and fact). */
  sharedRelationships: { company: string; a: Relationship; b: Relationship }[];
  customerWins: Record<Side, DeepDiveReport["body"]["customerWins"]>;
  /** Events in the 12 months before each report was made. */
  recentEvents: Record<Side, DeepDiveReport["body"]["events"]>;
}

export type Comparison = MarketComparison | DeepDiveComparison;

export class CompareModeError extends Error {
  constructor() {
    super("A market report and an incumbent deep-dive cannot be compared. Choose two reports of the same kind.");
    this.name = "CompareModeError";
  }
}

function competitors(r: MarketReport): Named[] {
  return r.body.competitors.filter((c) => c.included).map((c) => ({ name: c.name, fact: c.sellsInCountry ?? c.sellsProduct }));
}

/** Price ranges by currency and period, lowest to highest; plans without a found price are left out. */
export function priceRanges(r: MarketReport): PriceRange[] {
  const name = (id: string) => r.body.competitors.find((c) => c.id === id)?.name ?? id;
  const groups = new Map<string, PriceRange>();
  for (const p of r.body.prices) {
    if (p.status !== "found" || p.amount === null || !p.currency) continue;
    const entry = { amount: p.amount, plan: p.plan, competitor: name(p.competitorId), fact: p.fact };
    const key = `${p.currency}|${p.period ?? ""}`;
    const g = groups.get(key);
    if (!g) groups.set(key, { currency: p.currency, period: p.period, min: entry, max: entry, plans: 1 });
    else {
      g.plans += 1;
      if (entry.amount < g.min.amount) g.min = entry;
      if (entry.amount > g.max.amount) g.max = entry;
    }
  }
  return [...groups.values()].sort((x, y) => y.plans - x.plans);
}

function compareMarket(a: MarketReport, b: MarketReport): MarketComparison {
  const inB = new Map(competitors(b).map((c) => [nameKey(c.name), c]));
  const inA = new Set(competitors(a).map((c) => nameKey(c.name)));
  const shared: { a: Named; b: Named }[] = [];
  const onlyA: Named[] = [];
  for (const c of competitors(a)) {
    const match = inB.get(nameKey(c.name));
    if (match) shared.push({ a: c, b: match });
    else onlyA.push(c);
  }
  return {
    mode: "market",
    competitors: { shared, onlyA, onlyB: competitors(b).filter((c) => !inA.has(nameKey(c.name))) },
    prices: { a: priceRanges(a), b: priceRanges(b) },
    figures: { a: a.body.marketFigures, b: b.body.marketFigures },
  };
}

/** The latest recurring (or unknown) revenue line, by the date its fact is as of; one-off payments are skipped. */
export function latestRevenue(r: DeepDiveReport): Revenue | null {
  const lines = r.body.revenue.filter((x) => x.type !== "one_off");
  return lines.reduce<Revenue | null>((best, x) => (!best || (x.fact.asOf ?? "") > (best.fact.asOf ?? "") ? x : best), null);
}

function recentEvents(r: DeepDiveReport): DeepDiveReport["body"]["events"] {
  const made = new Date(r.createdAt);
  const from = new Date(made);
  from.setUTCFullYear(made.getUTCFullYear() - 1);
  const since = from.toISOString().slice(0, 10);
  return r.body.events.filter((e) => e.date >= since).sort((x, y) => y.date.localeCompare(x.date));
}

function compareDeepDive(a: DeepDiveReport, b: DeepDiveReport): DeepDiveComparison {
  const inB = new Map<string, Relationship>();
  for (const r of b.body.relationships) if (!inB.has(nameKey(r.company))) inB.set(nameKey(r.company), r);
  const seen = new Set<string>();
  const shared: DeepDiveComparison["sharedRelationships"] = [];
  for (const r of a.body.relationships) {
    const key = nameKey(r.company);
    const match = inB.get(key);
    if (match && !seen.has(key)) {
      seen.add(key);
      shared.push({ company: r.company, a: r, b: match });
    }
  }
  return {
    mode: "deep_dive",
    latestRevenue: { a: latestRevenue(a), b: latestRevenue(b) },
    sharedRelationships: shared,
    customerWins: { a: a.body.customerWins, b: b.body.customerWins },
    recentEvents: { a: recentEvents(a), b: recentEvents(b) },
  };
}

/** Compares two reports of the same mode; throws CompareModeError for a market report and a deep-dive. */
export function compareReports(a: Report, b: Report): Comparison {
  if (a.mode === "market" && b.mode === "market") return compareMarket(a, b);
  if (a.mode === "deep_dive" && b.mode === "deep_dive") return compareDeepDive(a, b);
  throw new CompareModeError();
}
