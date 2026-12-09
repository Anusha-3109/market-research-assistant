import type { DeepDiveReport, Fact, MarketReport, Report } from "@/backend/report/schema";

/**
 * What changed between an earlier report and a newer one on the same research.
 * Code compares the parts with a fixed shape (competitors, prices, market
 * figures, revenue, relationships, customer wins, events); text the model
 * words differently each time (overview, SWOT, analysis) is not compared.
 *
 * "not_found" means an item of the earlier report was not found this time:
 * searches find different pages on each run, so it is never called "gone".
 */

export type ChangeArea = "competitors" | "prices" | "marketFigures" | "revenue" | "relationships" | "customerWins" | "events";
export type ChangeType = "added" | "changed" | "not_found";

export interface Change {
  area: ChangeArea;
  type: ChangeType;
  /** What the change is about, e.g. "tl;dv" or "tl;dv · Pro". */
  label: string;
  /** The earlier value (its source is in the earlier report). */
  before: string | null;
  /** The newer value. */
  after: string | null;
  /** The newer report's fact for the new value, so it is cited there; null when nothing was found this time. */
  fact: Fact | null;
}

/** A name or label as a key: case, accents, spaces and punctuation ignored ("tl;dv" = "TLDV"). */
export function nameKey(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

const period = (p: string | null) => (p ? p.replace("per_", "per ").replace("_", " ") : "");

function priceText(p: MarketReport["body"]["prices"][number]): string {
  return [p.amount, p.currency, period(p.period)].filter((x) => x !== null && x !== "").join(" ");
}

function figureText(m: MarketReport["body"]["marketFigures"][number]): string {
  return `${m.amount ?? "?"} ${m.unit}`;
}

function revenueText(r: DeepDiveReport["body"]["revenue"][number]): string {
  return `${r.amount} ${r.unit}`;
}

/** Items of both reports by key; the first item wins when two share a key. */
function byKey<T>(items: readonly T[], key: (item: T) => string): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) {
    const k = key(item);
    if (k && !map.has(k)) map.set(k, item);
  }
  return map;
}

interface Compare<T> {
  area: ChangeArea;
  key: (item: T) => string;
  label: (item: T) => string;
  value: (item: T) => string | null;
  fact: (item: T) => Fact | null;
  /** Whether an earlier item missing now is shown as "not found this time". */
  showMissing: boolean;
}

function compare<T>(before: readonly T[], after: readonly T[], c: Compare<T>): Change[] {
  const old = byKey(before, c.key);
  const now = byKey(after, c.key);
  const changes: Change[] = [];
  for (const [k, item] of now) {
    const earlier = old.get(k);
    if (!earlier) changes.push({ area: c.area, type: "added", label: c.label(item), before: null, after: c.value(item), fact: c.fact(item) });
    else if (c.value(earlier) !== c.value(item)) {
      changes.push({ area: c.area, type: "changed", label: c.label(item), before: c.value(earlier), after: c.value(item), fact: c.fact(item) });
    }
  }
  if (c.showMissing) {
    for (const [k, item] of old) {
      if (!now.has(k)) changes.push({ area: c.area, type: "not_found", label: c.label(item), before: c.value(item), after: null, fact: null });
    }
  }
  return changes;
}

function marketChanges(before: MarketReport, after: MarketReport): Change[] {
  const included = (r: MarketReport) => r.body.competitors.filter((c) => c.included);
  const competitorChanges = compare(included(before), included(after), {
    area: "competitors",
    key: (c) => nameKey(c.name),
    label: (c) => c.name,
    value: () => null,
    fact: (c) => c.sellsInCountry ?? c.sellsProduct,
    showMissing: true,
  });
  // A competitor not found this time: its prices are not listed again as not found.
  const missing = new Set(competitorChanges.filter((c) => c.type === "not_found").map((c) => nameKey(c.label)));

  const prices = (r: MarketReport) => {
    const name = (id: string) => r.body.competitors.find((c) => c.id === id)?.name ?? id;
    return r.body.prices.filter((p) => p.status === "found").map((p) => ({ ...p, name: name(p.competitorId) }));
  };
  const priceChanges = compare(prices(before), prices(after), {
    area: "prices",
    key: (p) => `${nameKey(p.name)}|${nameKey(p.plan)}`,
    label: (p) => `${p.name} · ${p.plan}`,
    value: priceText,
    fact: (p) => p.fact,
    showMissing: true,
  }).filter((c) => !(c.type === "not_found" && missing.has(nameKey(c.label.split(" · ")[0]))));

  const figureChanges = compare(before.body.marketFigures, after.body.marketFigures, {
    area: "marketFigures",
    key: (m) => `${nameKey(m.label)}|${m.year ?? ""}`,
    label: (m) => (m.year ? `${m.label} (${m.year})` : m.label),
    value: figureText,
    fact: (m) => m.fact,
    showMissing: true,
  });
  return [...competitorChanges, ...priceChanges, ...figureChanges];
}

function deepDiveChanges(before: DeepDiveReport, after: DeepDiveReport): Change[] {
  return [
    // Older periods drop out as newer ones come in, so a missing period is not listed.
    ...compare(before.body.revenue, after.body.revenue, {
      area: "revenue",
      key: (r) => `${nameKey(r.period)}|${nameKey(r.label)}`,
      label: (r) => `${r.period} · ${r.label}`,
      value: revenueText,
      fact: (r) => r.fact,
      showMissing: false,
    }),
    ...compare(before.body.relationships, after.body.relationships, {
      area: "relationships",
      key: (r) => `${nameKey(r.company)}|${r.type}`,
      label: (r) => r.company,
      value: (r) => r.type,
      fact: (r) => r.fact,
      showMissing: true,
    }),
    ...compare(before.body.customerWins, after.body.customerWins, {
      area: "customerWins",
      key: (w) => `${nameKey(w.customerName ?? w.customerDescription)}|${nameKey(w.product)}`,
      label: (w) => `${w.customerName ?? w.customerDescription} · ${w.product}`,
      value: () => null,
      fact: (w) => w.fact,
      showMissing: false,
    }),
    ...compare(before.body.events, after.body.events, {
      area: "events",
      key: (e) => `${e.date}|${e.type}`,
      label: (e) => `${e.date} · ${e.fact.claim}`,
      value: () => null,
      fact: (e) => e.fact,
      showMissing: false,
    }),
  ];
}

/** The changes from an earlier report to a newer one; none when they are of different modes. */
export function reportChanges(before: Report, after: Report): Change[] {
  if (before.mode === "market" && after.mode === "market") return marketChanges(before, after);
  if (before.mode === "deep_dive" && after.mode === "deep_dive") return deepDiveChanges(before, after);
  return [];
}

/** Whether two runs researched the same thing: same mode and the same inputs, case and spacing ignored. */
export function sameResearch(a: { mode: string; input: Record<string, string> }, b: { mode: string; input: Record<string, string> }): boolean {
  if (a.mode !== b.mode) return false;
  const keys = new Set([...Object.keys(a.input), ...Object.keys(b.input)]);
  const norm = (v: string | undefined) => (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return [...keys].every((k) => norm(a.input[k]) === norm(b.input[k]));
}
