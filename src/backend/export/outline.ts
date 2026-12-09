import type { Analysis, Fact, Report } from "@/backend/report/schema";
import { translator, type MessageKey, type Translate } from "@/backend/i18n/translate";
import { euEntryText, euNoneText } from "@/backend/report/eu-text";

/**
 * A saved report as plain sections and lines, the same content the report page
 * shows: each fact keeps the numbers of its sources ([1] is the first source in
 * the list), analysis and estimates keep their labels, and a customer the source
 * does not name stays unnamed. Markdown, PDF and slides are all made from this,
 * so the three downloads always say the same thing. No model is called. The
 * headings and labels are in the report's language (the text is as written).
 */

export interface Line {
  text: string;
  /** Source numbers, as in the source list. */
  refs: number[];
  /** Labels such as "analysis", "estimate by others", "one-off". */
  tags: string[];
}

export interface Block {
  title: string;
  lines: Line[];
  /** The deep-dive's revenue section, which gets a chart in the slides. */
  revenue?: boolean;
}

export interface SourceLine {
  n: number;
  title: string;
  site: string;
  /** Only http and https addresses; anything else is dropped. */
  url: string | null;
  /** "own website" or "official filing", in the report's language. */
  label: string | null;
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

export function reportOutline(report: Report, t: Translate = translator("en"), locale = t("report.numberLocale")): Outline {
  const plural = (n: number, one: MessageKey, many: MessageKey) => t(n === 1 ? one : many, { n });
  const period = (p: string) => (p === "other" ? "" : t(`export.period.${p}` as MessageKey));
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
    tags: [t("report.analysis")],
  });
  const fact = (f: Fact, text = f.claim, tags: string[] = []): Line => ({ text: clean(text), refs: refs(f), tags });

  const blocks: Block[] = [];
  const add = (title: string, lines: Line[], revenue = false) => blocks.push({ title, lines, ...(revenue ? { revenue } : {}) });
  // EU funding (CORDIS): one line per project, with its source; a sentence when nothing was found. Absent in older reports.
  const addEuFunding = () => {
    const section = report.body.euFunding;
    if (!section) return;
    const none = euNoneText(section, t);
    if (!section.entries.length && !none) return;
    add(
      t("report.euFunding"),
      none
        ? [{ text: clean(none), refs: [], tags: [] }]
        : section.entries.map((e) => {
            const x = euEntryText(e, t, locale);
            return { text: clean([x.project, x.line, x.partners].filter(Boolean).join(" — ")), refs: refs(e.fact), tags: [t("report.euDatabase")] };
          }),
    );
  };
  let summary: string[];
  let revenue: RevenueBar[] = [];
  let subject: string;

  if (report.mode === "market") {
    const b = report.body;
    subject = `${report.input.product} · ${report.input.country}`;
    const name = (id: string) => b.competitors.find((c) => c.id === id)?.name ?? id;
    const included = b.competitors.filter((c) => c.included);
    const found = b.prices.filter((p) => p.status === "found");
    summary = [
      plural(included.length, "export.count.company", "export.count.companies"),
      t(b.prices.length === 1 ? "export.count.priceFound" : "export.count.pricesFound", { found: found.length, n: b.prices.length }),
      ...(b.prices.some((p) => p.status === "on_request") ? [t("export.count.onRequest", { n: b.prices.filter((p) => p.status === "on_request").length })] : []),
      plural(b.marketFigures.length, "export.count.marketFigure", "export.count.marketFigures"),
      plural(report.sources.length, "export.count.source", "export.count.sources"),
    ];
    add(t("report.overview"), b.overview.map((x) => (x.kind === "analysis" ? analysis(x) : fact(x))));
    add(t("report.competitors"), [
      ...included.map((c) => {
        const site = safeUrl(c.website);
        return { text: clean(site ? `${c.name} (${new URL(site).hostname.replace(/^www\./, "")})` : c.name), refs: refs(c.sellsInCountry), tags: [] };
      }),
    ]);
    add(
      t("report.prices"),
      b.prices.map((p) =>
        p.status === "found"
          ? { text: clean(`${name(p.competitorId)}: ${p.plan} · ${p.amount ?? "?"} ${p.currency ?? ""} ${p.period ? period(p.period) : ""}`), refs: refs(p.fact), tags: [] }
          : p.status === "on_request"
            ? { text: clean(`${name(p.competitorId)}: ${t("report.priceOnRequest")}`), refs: refs(p.fact), tags: [] }
            : { text: clean(`${name(p.competitorId)}: ${t("report.priceNotFound")}`), refs: [], tags: [] },
      ),
    );
    add(t("report.marketSize"), b.marketFigures.map((m) => fact(m.fact, `${m.label}: ${m.amount ?? "?"} ${m.unit}${m.year ? ` (${m.year})` : ""}`, [t("report.estimateByOthers")])));
    addEuFunding();
    add(t("report.trends"), b.trends.map((x) => fact(x)));
    add(t("report.swot.strengths"), b.swot.strengths.map(analysis));
    add(t("report.swot.weaknesses"), b.swot.weaknesses.map(analysis));
    add(t("report.swot.opportunities"), b.swot.opportunities.map(analysis));
    add(t("report.swot.threats"), b.swot.threats.map(analysis));
  } else {
    const b = report.body;
    subject = `${b.company.name} (${b.company.ticker}) · ${b.company.market}`;
    summary = [
      plural(b.revenue.length, "export.count.revenueFigure", "export.count.revenueFigures"),
      plural(b.relationships.length, "export.count.relationship", "export.count.relationships"),
      plural(b.customerWins.length, "export.count.customerWin", "export.count.customerWins"),
      plural(report.sources.length, "export.count.source", "export.count.sources"),
    ];
    add(
      t("export.revenueSec"),
      [
        ...b.revenue.map((r) => fact(r.fact, `${r.period}: ${r.label} $${r.amount}M`, r.type === "one_off" ? [t("report.oneOff")] : [])),
        ...b.derived.map((d) => ({ text: clean(`${d.claim}: $${d.amount}M`), refs: [], tags: [t("report.workedOut", { formula: clean(d.formula) })] })),
      ],
      true,
    );
    revenue = revenueBars(b.revenue);
    for (const type of ["competitor", "partner", "supplier", "customer"] as const) {
      add(t(`report.group.${type}`), b.relationships.filter((r) => r.type === type).map((r) => fact(r.fact, r.note ? `${r.company}: ${r.note}` : r.company)));
    }
    // The name only when a source gives it; otherwise the description, marked as not named.
    add(t("export.customerWins"), b.customerWins.map((w) => fact(w.fact, `${w.customerName ?? t("export.notNamed", { description: w.customerDescription })}: ${w.product}`)));
    add(t("report.events"), b.events.map((e) => fact(e.fact, `${e.date}: ${e.fact.claim}`)));
    addEuFunding();
    add(t("report.smallCompany"), b.openings.smallCompany.map(analysis));
    add(t("report.largeOnly"), b.openings.largeCompanyOnly.map(analysis));
    add(t("report.risks"), b.risks.map(analysis));
  }

  return {
    title: clean(report.title),
    kind: report.mode === "market" ? t("export.kind.market") : t("export.kind.deep"),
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
      label: s.official ? (s.type === "sec_filing" || s.type === "earnings_release" ? t("report.officialFiling") : t("report.ownWebsite")) : s.type === "eu_project" ? t("report.euDatabase") : null,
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
