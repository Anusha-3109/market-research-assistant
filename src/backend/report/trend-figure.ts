import { amountInQuote } from "@/backend/agent/evidence";
import type { TrendFigure } from "@/backend/report/schema";

/** What the model says a trend's number is; null when the trend states no share or growth rate. */
export interface TrendFigureAnswer {
  label: string;
  value: number;
  year: number | null;
  /** The same percentage for other years the quote states; null or empty when it states none. */
  otherYears?: { year: number; value: number }[] | null;
}

/** A year and a percentage, both stated in the quote. */
export interface YearPoint {
  year: number;
  value: number;
}

const isPercent = (v: number) => Number.isFinite(v) && v >= 0 && v <= 100;

/**
 * The points a trend's line may be drawn from: its own year and value, then each
 * other year whose year and percentage are both in the quote, one per year, oldest
 * first. Empty unless the figure has a year and at least one other year checks out.
 */
export function yearPoints(figure: Pick<TrendFigure, "value" | "year" | "otherYears">, quote: string): YearPoint[] {
  if (figure.year === null || !figure.otherYears?.length) return [];
  const points: YearPoint[] = [{ year: figure.year, value: figure.value }];
  for (const p of figure.otherYears) {
    if (!Number.isInteger(p.year) || !isPercent(p.value)) continue;
    if (points.some((q) => q.year === p.year)) continue;
    if (!amountInQuote(p.year, quote) || !percentInQuote(p.value, quote)) continue;
    points.push({ year: p.year, value: p.value });
  }
  return points.length < 2 ? [] : points.sort((a, b) => a.year - b.year);
}

/**
 * True when the quote states the number as a percentage: "22.3%", "22,3 %",
 * "38.5 percent". A number written without a percent sign (an amount, a year) does not count.
 */
export function percentInQuote(value: number, quote: string): boolean {
  for (const m of quote.matchAll(/(\d[\d.,]*)\s*(?:%|percent\b|per cent\b|pct\b|Prozent\b|pour cent\b|por ciento\b|per cento\b|procent\b)/gi)) {
    const text = m[1].replace(/[.,]$/, "");
    const readings = [Number(text.replace(/,/g, "")), Number(text.replace(/\./g, "").replace(",", "."))];
    if (readings.some((n) => Number.isFinite(n) && Math.abs(n - value) < 0.005)) return true;
  }
  return false;
}

/**
 * The trend's figure as it may be saved: only a percentage between 0 and 100
 * that its quote states, with a short label; a year the quote does not state is
 * left empty. Anything else gives no figure (the trend itself stays).
 */
export function checkedTrendFigure(answer: TrendFigureAnswer | null | undefined, quote: string): TrendFigure | undefined {
  if (!answer) return undefined;
  const label = answer.label.replace(/\s+/g, " ").trim();
  if (!label || label.length > 80) return undefined;
  if (!isPercent(answer.value)) return undefined;
  if (!percentInQuote(answer.value, quote)) return undefined;
  const year = answer.year !== null && Number.isInteger(answer.year) && amountInQuote(answer.year, quote) ? answer.year : null;
  // Other years are kept only when each year and its percentage are in the quote.
  const others = yearPoints({ value: answer.value, year, otherYears: answer.otherYears ?? undefined }, quote).filter((p) => p.year !== year);
  return { label, value: answer.value, unit: "%", year, ...(others.length > 0 ? { otherYears: others.slice(0, 6) } : {}) };
}
