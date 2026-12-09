import { nameKey } from "@/backend/report/changes";
import type { DeepDiveReport, Fact, MarketReport, Trend } from "@/backend/report/schema";
import { percentInQuote, yearPoints, type YearPoint } from "@/backend/report/trend-figure";

/**
 * The numbers behind the report's charts, worked out in code (no model).
 * Every value keeps the fact it came from, so the chart can show its sources.
 */

// ------------------------------------------------------------ price ladder

export interface LadderRow {
  /** Competitor name; a competitor with plans in two currencies has one row per currency. */
  name: string;
  currency: string | null;
  /** Distinct monthly amounts, lowest first. */
  amounts: number[];
  facts: Fact[];
}

/** The periods a price can have; each one gets its own ladder and scale, so a weekly price is never read on a monthly scale. */
export const PRICE_PERIODS = ["per_month", "per_week", "per_year", "per_unit", "one_time", "other"] as const;
export type PricePeriod = (typeof PRICE_PERIODS)[number];

export interface Ladder {
  period: PricePeriod;
  rows: LadderRow[];
  /** The end of the scale, a round number at or above the highest amount. */
  max: number;
  /** Where the scale's lines and numbers go, from 0 to max. */
  ticks: number[];
  /** Competitors whose prices were looked for but are not published. */
  notPublished: string[];
}

/** One ladder for each period that has a price, in PRICE_PERIODS order. */
export function priceLadders(report: MarketReport): Ladder[] {
  return PRICE_PERIODS.flatMap((period) => {
    const ladder = priceLadder(report, period);
    return ladder ? [ladder] : [];
  });
}

/** Each included competitor's plans for one period; currencies are never converted. Null when no price was found for that period. */
export function priceLadder(report: MarketReport, period: PricePeriod = "per_month"): Ladder | null {
  const b = report.body;
  const rows: LadderRow[] = [];
  const included = b.competitors.filter((c) => c.included);
  for (const c of included) {
    const plans = b.prices.filter((p) => p.competitorId === c.id && p.status === "found" && p.period === period && typeof p.amount === "number" && p.amount > 0);
    const currencies = [...new Set(plans.map((p) => p.currency))];
    for (const currency of currencies) {
      const own = plans.filter((p) => p.currency === currency);
      rows.push({
        name: c.name,
        currency,
        amounts: [...new Set(own.map((p) => p.amount as number))].sort((a, z) => a - z),
        facts: own.flatMap((p) => (p.fact ? [p.fact] : [])),
      });
    }
  }
  if (!rows.length) return null;
  // Not published: looked for, and no price found in any period.
  const notPublished = included
    .filter((c) => !b.prices.some((p) => p.competitorId === c.id && p.status === "found") && b.prices.some((p) => p.competitorId === c.id && p.status === "not_found"))
    .map((c) => c.name);
  const { max, ticks } = niceScale(Math.max(...rows.flatMap((r) => r.amounts)));
  return { period, rows, max, ticks, notPublished };
}

/** A scale from 0 with at most 5 round steps (1, 2, 2.5 or 5 times a power of ten) that reaches the highest value. */
export function niceScale(highest: number): { max: number; ticks: number[] } {
  if (!(highest > 0)) return { max: 1, ticks: [0, 1] };
  const power = 10 ** Math.floor(Math.log10(highest / 5));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => Math.ceil(highest / s - 1e-9) <= 5) ?? 10 * power;
  const count = Math.ceil(highest / step - 1e-9);
  const ticks = Array.from({ length: count + 1 }, (_, i) => Math.round(i * step * 1000) / 1000);
  return { max: ticks[ticks.length - 1], ticks };
}

// ------------------------------------------------------------ revenue bars

export interface RevenueBar {
  period: string;
  /** The period's end date (YYYY-MM-DD) when the period names one, for the label. */
  date: string | null;
  total: number;
  oneOff: number;
  /** The rest of the period's revenue, without one-offs. */
  rest: number;
  facts: Fact[];
}

export interface RevenueChart {
  unit: string;
  bars: RevenueBar[];
  /** Rows left out because they are in another unit. */
  leftOut: number;
}

const dateOf = (period: string) => period.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;

/**
 * Revenue per period, oldest first, in the unit most rows use. A reported total
 * (type unknown) is the bar's height and includes the period's one-offs; when
 * only recurring revenue is given, the one-offs are stacked on top of it.
 */
export function revenueBars(report: DeepDiveReport): RevenueChart | null {
  const all = report.body.revenue;
  if (!all.length) return null;
  const units = new Map<string, number>();
  for (const r of all) units.set(r.unit, (units.get(r.unit) ?? 0) + 1);
  const unit = [...units.entries()].sort((a, z) => z[1] - a[1])[0][0];
  const rows = all.filter((r) => r.unit === unit);
  const periods = [...new Set(rows.map((r) => r.period))].sort((a, z) => (dateOf(a) ?? a).localeCompare(dateOf(z) ?? z));
  const bars = periods.map((period) => {
    const own = rows.filter((r) => r.period === period);
    const oneOff = own.filter((r) => r.type === "one_off").reduce((s, r) => s + r.amount, 0);
    const reported = own.find((r) => r.type === "unknown");
    const recurring = own.find((r) => r.type === "recurring");
    let total: number;
    let rest: number;
    if (reported && reported.amount >= oneOff) {
      total = reported.amount;
      rest = total - oneOff;
    } else if (recurring) {
      rest = recurring.amount;
      total = rest + oneOff;
    } else if (reported) {
      total = reported.amount;
      rest = total;
    } else {
      total = oneOff;
      rest = 0;
    }
    const used = own.filter((r) => r.type === "one_off" || r === (reported && reported.amount >= oneOff ? reported : recurring ?? reported));
    const round = (n: number) => Math.round(n * 10) / 10;
    return { period, date: dateOf(period), total: round(total), oneOff: round(oneOff), rest: round(rest), facts: used.map((r) => r.fact) };
  });
  return { unit, bars, leftOut: all.length - rows.length };
}

// -------------------------------------------------------- relationship map

type Relationship = DeepDiveReport["body"]["relationships"][number];
export interface MapNode {
  /** The relationship's place in the report's list, to show its quote. */
  index: number;
  relationship: Relationship;
}

export const MAP_SIDE_LIMIT = 6;

/** Competitors on the left, customers, partners and suppliers on the right, at most 6 a side. */
export function relationshipSides(report: DeepDiveReport): { left: MapNode[]; right: MapNode[]; more: number } | null {
  const all = report.body.relationships.map((relationship, index) => ({ index, relationship }));
  if (!all.length) return null;
  const left = all.filter((n) => n.relationship.type === "competitor");
  const right = all.filter((n) => n.relationship.type !== "competitor");
  const shown = { left: left.slice(0, MAP_SIDE_LIMIT), right: right.slice(0, MAP_SIDE_LIMIT) };
  return { ...shown, more: all.length - shown.left.length - shown.right.length };
}

// ------------------------------------------------------- market size trend

type MarketFigure = MarketReport["body"]["marketFigures"][number];

export interface TrendPoint {
  year: number;
  /** In the chart's scale (million or billion of the currency). */
  value: number;
  /** After this year: a projection, drawn hollow on a dashed line. */
  projected: boolean;
  fact: Fact;
}

export interface TrendSeries {
  /** The figures' shared label, without years and words like "projection". */
  name: string;
  points: TrendPoint[];
}

export interface MarketTrend {
  currency: string;
  scale: "million" | "billion";
  series: TrendSeries[];
  /** Money figures in another currency: never converted, left to the table. */
  otherCurrency: number;
  /** Figures that are not money for a year (a share, a growth rate, no year): listed under the chart. */
  notDrawn: MarketFigure[];
  /** The current year with its fraction, for the "today" line. */
  today: number;
  /** Lines beyond the limit, left to the table. */
  moreSeries: number;
}

const SCALE: [RegExp, number][] = [
  [/\btrillions?\b|\btn\b/i, 1_000_000],
  [/\bbillions?\b|\bbn\b/i, 1_000],
  [/\bmillions?\b|\bmn\b|\bmio\b/i, 1],
  [/\bthousands?\b/i, 0.001],
];

/** The currency and the amount in millions, or null when the figure is not an amount of money (a share, a rate). */
export function moneyOf(amount: number, unit: string): { currency: string; millions: number } | null {
  if (/%|percent|cagr|share|rate/i.test(unit)) return null;
  const sign = ({ "€": "EUR", $: "USD", "£": "GBP" } as Record<string, string>)[unit.match(/[€$£]/)?.[0] ?? ""];
  // An ISO code in capitals (EUR, USD); lower-case three-letter words ("net", "per") are not currencies.
  const currency = unit.match(/\b([A-Z]{3})\b/)?.[1] ?? sign;
  if (!currency) return null;
  const factor = SCALE.find(([re]) => re.test(unit))?.[1] ?? 1e-6;
  return { currency, millions: amount * factor };
}

const SERIES_NOISE = /\b(projected|projections?|forecast(?:ed)?|estimated?|expected|size|value|in|for|by|of|the|to|from|reach(?:es|ing)?)\b/gi;

/** What two figures of the same market have in common: the label without years, parentheses and words like "projection". */
export function seriesKey(label: string): string {
  return nameKey(label.replace(/\([^)]*\)/g, " ").replace(/\b(19|20)\d{2}\b/g, " ").replace(SERIES_NOISE, " "));
}

const seriesName = (label: string) =>
  label
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/\b(projected|projections?|forecast(?:ed)?|in|for|by)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

export const TREND_SERIES_LIMIT = 6;

/**
 * Market size over time: money figures with a year, in the currency most of
 * them use. Two figures share a line only when their labels are the same once
 * years and words like "projection" are left out, and never two in one year;
 * any other figure is a point of its own. Null when fewer than two points.
 */
export function marketTrend(report: MarketReport, now: Date): MarketTrend | null {
  const figures = report.body.marketFigures;
  const money = figures.flatMap((f) => {
    const m = f.amount !== null && f.year !== null ? moneyOf(f.amount, f.unit) : null;
    return m ? [{ f, ...m }] : [];
  });
  const notDrawn = figures.filter((f) => !money.some((m) => m.f === f));
  if (money.length < 2) return null;

  const counts = new Map<string, number>();
  for (const m of money) counts.set(m.currency, (counts.get(m.currency) ?? 0) + 1);
  const currency = [...counts.entries()].sort((a, z) => z[1] - a[1])[0][0];
  const drawn = money.filter((m) => m.currency === currency);
  if (drawn.length < 2) return null;

  const scale = Math.max(...drawn.map((m) => m.millions)) >= 1000 ? "billion" : "million";
  const thisYear = now.getUTCFullYear();
  const point = (m: (typeof drawn)[number]): TrendPoint => ({
    year: m.f.year as number,
    value: Math.round((scale === "billion" ? m.millions / 1000 : m.millions) * 100) / 100,
    projected: (m.f.year as number) > thisYear,
    fact: m.f.fact,
  });

  const groups = new Map<string, typeof drawn>();
  for (const m of drawn) {
    const key = seriesKey(m.f.label) || m.f.label;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const series: TrendSeries[] = [];
  for (const list of groups.values()) {
    const years = list.map((m) => m.f.year);
    // Two figures for one year are two different measures: never joined.
    const parts = new Set(years).size === years.length ? [list] : list.map((m) => [m]);
    for (const part of parts) {
      const points = part.map(point).sort((a, z) => a.year - z.year);
      series.push({ name: seriesName(part[0].f.label) || part[0].f.label, points });
    }
  }
  series.sort((a, z) => z.points.length - a.points.length);

  const start = Date.UTC(thisYear, 0, 1);
  const today = thisYear + (now.getTime() - start) / (Date.UTC(thisYear + 1, 0, 1) - start);
  return { currency, scale, series: series.slice(0, TREND_SERIES_LIMIT), otherCurrency: money.length - drawn.length, notDrawn, today, moreSeries: Math.max(series.length - TREND_SERIES_LIMIT, 0) };
}

// ------------------------------------------------------------ trend percentages

export interface TrendBar {
  label: string;
  value: number;
  year: number | null;
  fact: Fact;
}

/** One trend's percentage over the years its quote states. */
export interface TrendLine {
  label: string;
  /** Oldest first, at least two. */
  points: YearPoint[];
  fact: Fact;
}

/** Lines drawn at most; further trends with years are drawn as bars of their latest value. */
export const TREND_LINE_LIMIT = 6;

export interface TrendCharts {
  /** Trends whose quote states the percentage for two or more years. */
  lines: TrendLine[];
  /** Line chart scale (0 to 100) and its years, oldest first. */
  lineMax: number;
  lineTicks: number[];
  years: number[];
  /** Single percentages, largest first; empty unless there are at least two. */
  bars: TrendBar[];
  barMax: number;
  barTicks: number[];
  /** Trends not drawn: shown as text with the charts. */
  withoutFigure: Trend[];
}

const percentScale = (top: number) => {
  const { max, ticks } = niceScale(top);
  return { max: Math.min(max, 100), ticks: ticks.filter((v) => v <= 100) };
};

/**
 * The shares and growth rates the trends state: a line for a trend whose quote
 * states the percentage for two or more years, a bar for a single percentage. A
 * figure is drawn only when its percentages (and years, for a line) are in its
 * trend's quote, checked again here, also for saved reports. A single bar says
 * nothing a sentence does not, so one leftover bar stays text. Null when nothing is drawn.
 */
export function trendCharts(report: MarketReport): TrendCharts | null {
  const lines: TrendLine[] = [];
  const bars: TrendBar[] = [];
  const withoutFigure: Trend[] = [];
  for (const t of report.body.trends) {
    const f = t.figure;
    if (!f || !percentInQuote(f.value, t.quote)) {
      withoutFigure.push(t);
      continue;
    }
    const points = yearPoints(f, t.quote);
    if (points.length >= 2 && lines.length < TREND_LINE_LIMIT) lines.push({ label: f.label, points, fact: t });
    else bars.push({ label: f.label, value: f.value, year: f.year, fact: t });
  }
  if (bars.length === 1) withoutFigure.push(bars.pop()!.fact as Trend);
  if (lines.length === 0 && bars.length === 0) return null;
  bars.sort((a, b) => b.value - a.value);
  const line = percentScale(Math.max(0, ...lines.flatMap((l) => l.points.map((p) => p.value))));
  const bar = percentScale(Math.max(0, ...bars.map((b) => b.value)));
  const years = [...new Set(lines.flatMap((l) => l.points.map((p) => p.year)))].sort((a, b) => a - b);
  return { lines, lineMax: line.max, lineTicks: line.ticks, years, bars, barMax: bar.max, barTicks: bar.ticks, withoutFigure };
}
