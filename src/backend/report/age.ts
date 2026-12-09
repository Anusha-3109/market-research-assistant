import type { Fact, Report } from "@/backend/report/schema";

/**
 * How old the facts of a report are, so a stale page or market figure is not
 * quoted as current. Each fact takes the best date it has: the newest publish
 * date of its sources, else the date the fact is as of, else (a market figure)
 * its year when that year is past. A fact is old when that date is more than
 * OLD_AFTER_YEARS before today. Facts resting only on EU project records are
 * not counted: their date is when the project started, not a stale page.
 * Worked out when the report is shown; nothing is stored.
 */

export const OLD_AFTER_YEARS = 2;

export interface FactAge {
  /** The date used, as YYYY-MM-DD (a year alone counts as its last day). */
  date: string | null;
  old: boolean;
}

export interface AgeSummary {
  /** Facts counted (all but those resting only on EU project records). */
  total: number;
  old: number;
  undated: number;
}

/** The day OLD_AFTER_YEARS years before `now`, as YYYY-MM-DD; a later date is not old. */
export function cutoff(now: Date): string {
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() - OLD_AFTER_YEARS);
  return d.toISOString().slice(0, 10);
}

/** Every fact in the report's body, once each. */
export function factsOf(report: Report): Fact[] {
  const facts = new Map<string, Fact>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.kind === "fact" && typeof o.id === "string" && !facts.has(o.id)) facts.set(o.id, o as unknown as Fact);
      Object.values(o).forEach(walk);
    }
  };
  walk(report.body);
  return [...facts.values()];
}

/** The age of every counted fact, by fact ID. */
export function factAges(report: Report, now: Date): Map<string, FactAge> {
  const sources = new Map(report.sources.map((s) => [s.id, s]));
  const figureYear = new Map<string, number>();
  if (report.mode === "market") for (const m of report.body.marketFigures) if (m.year) figureYear.set(m.fact.id, m.year);
  const limit = cutoff(now);
  const thisYear = now.getUTCFullYear();
  const ages = new Map<string, FactAge>();

  for (const fact of factsOf(report)) {
    const own = fact.sourceIds.map((id) => sources.get(id)).filter((s) => s !== undefined);
    if (own.length > 0 && own.every((s) => s.type === "eu_project")) continue;
    const published = own
      .map((s) => s.publishedAt)
      .filter((d): d is string => !!d)
      .sort()
      .pop();
    const year = figureYear.get(fact.id);
    const date = published ?? fact.asOf ?? (year && year < thisYear ? `${year}-12-31` : null);
    ages.set(fact.id, { date, old: date !== null && date < limit });
  }
  return ages;
}

/** How many of the report's facts are old, and how many have no date at all. */
export function ageSummary(report: Report, now: Date): AgeSummary {
  const ages = [...factAges(report, now).values()];
  return { total: ages.length, old: ages.filter((a) => a.old).length, undated: ages.filter((a) => a.date === null).length };
}
