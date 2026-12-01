import type { Analysis, Fact, Report } from "@/lib/report/schema";

/**
 * A saved report as plain sections and lines, the same content the report page
 * shows: each fact keeps the numbers of its sources ([1] is the first source in
 * the list), analysis and estimates keep their labels, and a customer the source
 * does not name stays unnamed. Markdown, PDF and slides are all made from this,
 * so the three downloads always say the same thing. No model is called.
 */

export interface Line {
  text: string;
  /** Source numbers, as in the source list. */
  refs: number[];
  /** Labels such as "analysis", "estimate by others", "one-off". */
  tags: string[];
  /** A company left out of the report: its name, shown struck through; `text` is then the reason. */
  left?: string;
}

export interface Block {
  title: string;
  lines: Line[];
}

export interface SourceLine {
  n: number;
  title: string;
  site: string;
  /** Only http and https addresses; anything else is dropped. */
  url: string | null;
  label: "own website" | "official filing" | null;
}

/** One period: the reported total split into recurring and one-off, so the bar's height is the total. */
export interface RevenueBar {
  period: string;
  recurring: number;
  oneOff: number;
}

export interface Outline {
  title: string;
  kind: string;
  /** e.g. "AI meeting assistant · Germany". */
  subject: string;
  /** The date the report was made, YYYY-MM-DD. */
  date: string;
  /** Counts for a summary: "4 companies", "12 sources". */
  summary: string[];
  blocks: Block[];
  /** Deep-dive only: revenue per period, for a chart. */
  revenue: RevenueBar[];
  sources: SourceLine[];
}

/** Keeps a web address only when it is http or https. */
export function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** One line of text: no line breaks or control characters from fetched pages. */
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const PERIOD: Record<string, string> = { one_time: "one time", per_week: "per week", per_month: "per month", per_year: "per year", per_unit: "per unit", other: "" };

export function reportOutline(report: Report): Outline {
  const number = new Map(report.sources.map((s, i) => [s.id, i + 1]));
  const refs = (fact: Fact | null | undefined) => [...new Set((fact?.sourceIds ?? []).map((id) => number.get(id)).filter((n): n is number => n !== undefined))];

  // Analysis points to facts; its sources are those facts' sources.
  const factSources = new Map<string, string[]>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.kind === "fact") factSources.set(String(o.id), o.sourceIds as string[]);
      Object.values(o).forEach(walk);
    }
  };
  walk(report.body);
  const analysis = (a: Analysis): Line => ({
    text: clean(a.text),
    refs: [...new Set(a.basedOn.flatMap((id) => factSources.get(id) ?? []).map((s) => number.get(s)).filter((n): n is number => n !== undefined))],
    tags: ["analysis"],
  });
  const fact = (f: Fact, text = f.claim, tags: string[] = []): Line => ({ text: clean(text), refs: refs(f), tags });

  const blocks: Block[] = [];
  const add = (title: string, lines: Line[]) => blocks.push({ title, lines });
  let summary: string[];
  let revenue: RevenueBar[] = [];
  let subject: string;

  if (report.mode === "market") {
    const b = report.body;
    subject = `${report.input.product} · ${report.input.country}`;
    const name = (id: string) => b.competitors.find((c) => c.id === id)?.name ?? id;
    const included = b.competitors.filter((c) => c.included);
    const found = b.prices.filter((p) => p.status === "found");
    summary = [plural(included.length, "company", "companies"), `${found.length} of ${plural(b.prices.length, "price")} found`, plural(b.marketFigures.length, "market figure"), plural(report.sources.length, "source")];
    add("Overview", b.overview.map((x) => (x.kind === "analysis" ? analysis(x) : fact(x))));
    add("Competitors", [
      ...included.map((c) => {
        const site = safeUrl(c.website);
        return { text: clean(site ? `${c.name} (${new URL(site).hostname.replace(/^www\./, "")})` : c.name), refs: refs(c.sellsInCountry), tags: [] };
      }),
      ...b.competitors.filter((c) => !c.included).map((c) => ({ text: clean(c.droppedReason ?? "left out"), refs: [], tags: ["left out"], left: clean(c.name) })),
    ]);
    add(
      "Prices (from each company's own website)",
      b.prices.map((p) =>
        p.status === "found"
          ? { text: clean(`${name(p.competitorId)}: ${p.plan} · ${p.amount ?? "?"} ${p.currency ?? ""} ${p.period ? PERIOD[p.period] : ""}`), refs: refs(p.fact), tags: [] }
          : { text: clean(`${name(p.competitorId)}: not found on its website`), refs: [], tags: [] },
      ),
    );
    add("Market size", b.marketFigures.map((m) => fact(m.fact, `${m.label}: ${m.amount ?? "?"} ${m.unit}${m.year ? ` (${m.year})` : ""}`, ["estimate by others"])));
    add("Trends", b.trends.map((t) => fact(t)));
    add("SWOT: strengths", b.swot.strengths.map(analysis));
    add("SWOT: weaknesses", b.swot.weaknesses.map(analysis));
    add("SWOT: opportunities", b.swot.opportunities.map(analysis));
    add("SWOT: threats", b.swot.threats.map(analysis));
  } else {
    const b = report.body;
    subject = `${b.company.name} (${b.company.ticker}) · ${b.company.market}`;
    summary = [plural(b.revenue.length, "revenue figure"), plural(b.relationships.length, "relationship"), plural(b.customerWins.length, "customer win"), plural(report.sources.length, "source")];
    add("Revenue (as reported to the SEC)", [
      ...b.revenue.map((r) => fact(r.fact, `${r.period}: ${r.label} $${r.amount}M`, r.type === "one_off" ? ["one-off"] : [])),
      ...b.derived.map((d) => ({ text: clean(`${d.claim}: $${d.amount}M`), refs: [], tags: [`worked out: ${clean(d.formula)}`] })),
    ]);
    revenue = revenueBars(b.revenue);
    for (const type of ["competitor", "partner", "supplier", "customer"] as const) {
      add(`${type[0].toUpperCase()}${type.slice(1)}s`, b.relationships.filter((r) => r.type === type).map((r) => fact(r.fact, r.note ? `${r.company}: ${r.note}` : r.company)));
    }
    // The name only when a source gives it; otherwise the description, marked as not named.
    add("Customer wins", b.customerWins.map((w) => fact(w.fact, `${w.customerName ?? `${w.customerDescription} (not named by the source)`}: ${w.product}`)));
    add("Events", b.events.map((e) => fact(e.fact, `${e.date}: ${e.fact.claim}`)));
    add("Where a small company could fit", b.openings.smallCompany.map(analysis));
    add("Only for large companies", b.openings.largeCompanyOnly.map(analysis));
    add("Risks", b.risks.map(analysis));
  }

  return {
    title: clean(report.title),
    kind: report.mode === "market" ? "Market report" : "Incumbent deep-dive",
    subject: clean(subject),
    date: report.createdAt.slice(0, 10),
    summary,
    blocks,
    revenue,
    sources: report.sources.map((s, i) => ({
      n: i + 1,
      title: clean(s.title),
      site: clean(s.site),
      url: safeUrl(s.url),
      label: s.official ? (s.type === "sec_filing" || s.type === "earnings_release" ? "official filing" : "own website") : null,
    })),
  };
}

/**
 * Revenue per period for a chart, oldest first. A period's reported total
 * includes its one-off items (the filing's total revenue does), so the bar is
 * split: total minus one-offs as recurring, the one-offs on top. A period with
 * only a one-off item shows just that.
 */
export function revenueBars(items: { period: string; type: string; amount: number }[]): RevenueBar[] {
  const periods = [...new Set(items.map((r) => r.period))].sort((a, b) => a.localeCompare(b));
  return periods.map((period) => {
    const here = items.filter((r) => r.period === period);
    const oneOff = here.filter((r) => r.type === "one_off").reduce((sum, r) => sum + r.amount, 0);
    const total = Math.max(0, ...here.filter((r) => r.type !== "one_off").map((r) => r.amount));
    return { period: clean(period), recurring: Math.round(Math.max(0, total - oneOff) * 10) / 10, oneOff: Math.round(oneOff * 10) / 10 };
  });
}

/** e.g. 2026-12-01-ai-meeting-assistant-germany.pdf */
export function exportFileName(report: Report, ext: "md" | "pdf" | "pptx"): string {
  const slug = report.title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `${report.createdAt.slice(0, 10)}-${slug || "report"}.${ext}`;
}
