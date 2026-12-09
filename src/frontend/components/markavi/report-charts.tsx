"use client";

import { useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { LinkPreview } from "@/frontend/components/markavi/link-preview";
import { localeOf } from "@/backend/i18n/languages";
import type { MessageKey } from "@/backend/i18n/translate";
import { marketTrend, niceScale, priceLadders, relationshipSides, revenueBars, trendCharts, type Ladder, type MapNode } from "@/backend/report/charts";
import type { DeepDiveReport, Fact, MarketReport, Report } from "@/backend/report/schema";

/**
 * The report's charts: monthly prices per competitor, revenue per period and
 * the company's relationships. The numbers come from `src/backend/report/charts.ts`;
 * every chart names the sources of what it draws, like every fact in the report.
 */

const CURRENCY_COLOUR: Record<string, string> = { EUR: "#1D9E75", USD: "#7F77DD" };
const colourOf = (c: string | null) => (c && CURRENCY_COLOUR[c]) || "#BA7517";

/** The source numbers of the facts a chart draws, each with its preview card, once per source; `bare` leaves out the word "Sources". */
export function ChartSources({ facts, report, bare = false }: { facts: Fact[]; report: Report; bare?: boolean }) {
  const { t } = useI18n();
  const number = new Map(report.sources.map((s, i) => [s.id, i + 1]));
  const quoteOf = new Map<string, string>();
  for (const f of facts) for (const id of f.sourceIds) if (!quoteOf.has(id)) quoteOf.set(id, f.quote);
  const ids = [...quoteOf.keys()].filter((id) => number.has(id)).sort((a, z) => (number.get(a) ?? 0) - (number.get(z) ?? 0));
  if (!ids.length) return null;
  return (
    <span className="flex flex-wrap items-baseline gap-x-1">
      {!bare && t("chart.sources")}
      {ids.map((id) => {
        const s = report.sources.find((x) => x.id === id)!;
        const quote = quoteOf.get(id) ?? "";
        return (
          <LinkPreview key={id} source={s} runId={report.runId} quote={quote} aria-label={t("report.citeLabel", { n: number.get(id) ?? "", quote, title: s.title })} className="text-[11px] text-blue-700 hover:underline dark:text-blue-400">
            [{number.get(id)}]
          </LinkPreview>
        );
      })}
    </span>
  );
}

/** True when the report has monthly prices to draw (otherwise only the list is shown). */
export const hasPriceChart = (report: MarketReport) => priceLadders(report).length > 0;

/** Each competitor's plans as dots: one ladder per period (monthly, weekly, one-time, ...), each on its own scale; currencies never converted. */
export function PriceLadder({ report }: { report: MarketReport }) {
  return (
    <>
      {priceLadders(report).map((ladder, k) => (
        <PriceFigure key={ladder.period} ladder={ladder} report={report} showNotPublished={k === 0} />
      ))}
    </>
  );
}

function PriceFigure({ ladder, report, showNotPublished }: { ladder: Ladder; report: MarketReport; showNotPublished: boolean }) {
  const { t } = useI18n();
  const { rows, max, ticks, notPublished } = ladder;
  const x = (v: number) => 170 + (v / max) * 470;
  const height = 30 + rows.length * 40 + 24;
  const currencies = [...new Set(rows.map((r) => r.currency ?? "?"))];
  return (
    <figure className="mb-4">
      <p className="mb-1 text-sm font-medium">{t(`chart.period.${ladder.period}` as MessageKey)}</p>
      <svg viewBox={`0 0 680 ${height}`} className="w-full" role="img" aria-label={t("chart.pricesLabel")}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={14} y2={height - 26} className="stroke-border" strokeDasharray="2 3" strokeWidth={0.5} />
            <text x={x(v)} y={height - 8} textAnchor="middle" className="fill-muted-foreground text-[11px]">
              {v}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const y = 30 + i * 40;
          const c = colourOf(r.currency);
          const name = r.name.length > 18 ? `${r.name.slice(0, 17)}…` : r.name;
          const below: boolean[] = [];
          let lastAbove = -Infinity;
          for (const a of r.amounts) {
            const tooClose = x(a) - lastAbove < 26;
            below.push(tooClose);
            if (!tooClose) lastAbove = x(a);
          }
          return (
            <g key={`${r.name}-${r.currency}`}>
              <text x={0} y={y} dominantBaseline="central" className="fill-foreground text-[13px]">
                <title>{r.name}</title>
                {name}
              </text>
              <text x={136} y={y} dominantBaseline="central" className="fill-muted-foreground text-[11px]">
                {r.currency}
              </text>
              <line x1={x(r.amounts[0])} x2={x(r.amounts[r.amounts.length - 1])} y1={y} y2={y} stroke={c} strokeWidth={2} opacity={0.35} />
              {r.amounts.map((a, k) => (
                <g key={a}>
                  <circle cx={x(a)} cy={y} r={6} fill={c} />
                  {/* A number too close to the one before it goes under its dot, so the two never run together. */}
                  <text x={x(a)} y={below[k] ? y + 17 : y - 12} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                    {a}
                  </text>
                </g>
              ))}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {currencies.map((c) => (
          <span key={c} className="flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-sm" style={{ background: colourOf(c) }} aria-hidden="true" />
            {t("chart.perMonth", { currency: c })}
          </span>
        ))}
        <span>{t("chart.notConverted")}</span>
        {showNotPublished && notPublished.length > 0 && <span>{t("chart.notPublished", { names: notPublished.join(", ") })}</span>}
        <ChartSources facts={rows.flatMap((r) => r.facts)} report={report} />
      </figcaption>
    </figure>
  );
}

/** True when the report has revenue to draw. */
export const hasRevenueChart = (report: DeepDiveReport) => revenueBars(report) !== null;

/** Revenue per period; a one-off amount is drawn apart, on top of the rest of that period's revenue. */
export function RevenueBars({ report }: { report: DeepDiveReport }) {
  const { t, language } = useI18n();
  const chart = revenueBars(report);
  if (!chart) return null;
  const { bars, unit, leftOut } = chart;
  const label = (b: (typeof bars)[number]) => {
    if (!b.date) return b.period.length > 14 ? `${b.period.slice(0, 13)}…` : b.period;
    const [y, m] = b.date.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(localeOf(language), { month: "short", year: "numeric", timeZone: "UTC" });
  };
  const max = Math.max(...bars.map((b) => b.total), 1);
  const h = (v: number) => (v / max) * 150;
  const step = 560 / bars.length;
  const w = Math.min(70, step * 0.55);
  return (
    <figure className="mb-4">
      <svg viewBox="0 0 680 220" className="w-full" role="img" aria-label={t("chart.revenueLabel", { unit })}>
        <line x1={40} x2={660} y1={185} y2={185} className="stroke-border" strokeWidth={0.5} />
        {bars.map((b, i) => {
          const bx = 60 + i * step + (step - w) / 2;
          return (
            <g key={b.period}>
              <title>{b.period}</title>
              <rect x={bx} y={185 - h(b.rest)} width={w} height={h(b.rest)} rx={3} fill="#378ADD" />
              {b.oneOff > 0 && (
                <>
                  <rect x={bx} y={185 - h(b.total) - 2} width={w} height={h(b.oneOff)} rx={3} fill="#EF9F27" />
                  <text x={bx + w + 6} y={185 - h(b.rest) - h(b.oneOff) / 2} dominantBaseline="central" className="fill-muted-foreground text-[11px]">
                    {t("chart.oneOffPlus", { n: b.oneOff })}
                  </text>
                </>
              )}
              <text x={bx + w / 2} y={185 - h(b.total) - 10} textAnchor="middle" className="fill-foreground text-[12px] font-medium">
                {b.total}
              </text>
              <text x={bx + w / 2} y={203} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                {label(b)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-sm bg-[#378ADD]" aria-hidden="true" />
          {t("chart.withoutOneOffs")}
        </span>
        {bars.some((b) => b.oneOff > 0) && (
          <span className="flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-sm bg-[#EF9F27]" aria-hidden="true" />
            {t("chart.oneOff")}
          </span>
        )}
        <span>{t("chart.unit", { unit })}</span>
        {leftOut > 0 && <span>{t("chart.leftOut", { n: leftOut })}</span>}
        <ChartSources facts={bars.flatMap((b) => b.facts)} report={report} />
      </figcaption>
    </figure>
  );
}

const REL = {
  competitor: { stroke: "#D85A30", fill: "#FAECE7", text: "#712B13" },
  customer: { stroke: "#1D9E75", fill: "#E1F5EE", text: "#085041" },
  partner: { stroke: "#7F77DD", fill: "#EEEDFE", text: "#3C3489" },
  supplier: { stroke: "#888780", fill: "#F1EFE8", text: "#444441" },
} as const;

/** The company in the middle: competitors on the left, customers, partners and suppliers on the right. Choose a name for its quote and source. */
export function RelationshipMap({ report }: { report: DeepDiveReport }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const sides = relationshipSides(report);
  if (!sides) return null;
  const { left, right, more } = sides;
  const typeName = (type: keyof typeof REL) => t(`chart.rel.${type}` as MessageKey);
  const rows = Math.max(left.length, right.length, 1);
  const height = 30 + rows * 42 + 10;
  const cy = height / 2;
  const y = (k: number, n: number) => cy + (k - (n - 1) / 2) * 42;
  const toggle = (i: number) => setOpen(open === i ? null : i);
  const node = ({ index, relationship: r }: MapNode, k: number, n: number, side: "l" | "r") => {
    const s = REL[r.type];
    const ny = y(k, n);
    const bx = side === "l" ? 20 : 520;
    const label = r.company.length > 18 ? `${r.company.slice(0, 17)}…` : r.company;
    const on = open === index;
    return (
      <g
        key={index}
        role="button"
        tabIndex={0}
        aria-pressed={on}
        aria-label={`${r.company}, ${typeName(r.type)}`}
        className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-[2.5]"
        onClick={() => toggle(index)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle(index);
          }
        }}
      >
        <line x1={side === "l" ? bx + 140 : 340 + 62} x2={side === "l" ? 340 - 62 : bx} y1={side === "l" ? ny : cy} y2={side === "l" ? cy : ny} stroke={s.stroke} strokeWidth={on ? 2 : 0.8} opacity={0.6} />
        <rect x={bx} y={ny - 14} width={140} height={28} rx={6} fill={s.fill} stroke={s.stroke} strokeWidth={on ? 1.5 : 0.5} />
        <text x={bx + 70} y={ny} textAnchor="middle" dominantBaseline="central" fontSize={12} fill={s.text}>
          {label}
        </text>
      </g>
    );
  };
  const picked = open === null ? null : report.body.relationships[open];
  const all = report.body.relationships;
  return (
    <figure className="mb-2">
      <svg viewBox={`0 0 680 ${height}`} className="w-full" aria-label={t("chart.relationshipsLabel", { company: report.body.company.name })}>
        {left.map((x, k) => node(x, k, left.length, "l"))}
        {right.map((x, k) => node(x, k, right.length, "r"))}
        <rect x={278} y={cy - 22} width={124} height={44} rx={8} className="fill-muted stroke-border" strokeWidth={0.5} />
        <text x={340} y={cy} textAnchor="middle" dominantBaseline="central" className="fill-foreground text-[13px] font-medium">
          {report.body.company.name.length > 16 ? `${report.body.company.name.slice(0, 15)}…` : report.body.company.name}
        </text>
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {(Object.keys(REL) as (keyof typeof REL)[])
          .filter((k) => all.some((r) => r.type === k))
          .map((k) => (
            <span key={k} className="flex items-center gap-1.5">
              <i className="inline-block size-2.5 rounded-sm" style={{ background: REL[k].stroke }} aria-hidden="true" />
              {typeName(k)}
            </span>
          ))}
        {more > 0 && <span>{t("chart.more", { n: more })}</span>}
        <span>{t("chart.pickName")}</span>
      </figcaption>
      {picked && (
        <blockquote aria-live="polite" className="mt-2 rounded-md bg-muted/50 p-3 text-sm">
          <span className="font-medium">{picked.company}</span> · {typeName(picked.type)}
          <span className="mt-1 block text-muted-foreground">“{picked.fact.quote}”</span>
          <span className="mt-1 block text-xs text-muted-foreground">
            <ChartSources facts={[picked.fact]} report={report} />
          </span>
        </blockquote>
      )}
    </figure>
  );
}

const LINE_COLOURS = ["#1D9E75", "#7F77DD", "#BA7517", "#D85A30", "#378ADD", "#D4537E"];

/** True when the report has at least two market figures in money of one currency to draw. */
export const hasTrendChart = (report: MarketReport) => marketTrend(report, TODAY_NOT_NEEDED) !== null;
/** Whether there is a chart does not depend on the date (only which points are projections does). */
const TODAY_NOT_NEEDED = new Date(0);

/**
 * Market size over time: one line per market, solid up to today and dashed
 * after it, where the figures are projections (hollow points). Figures that
 * are not money for a year are listed under it with their sources.
 */
export function MarketTrendChart({ report }: { report: MarketReport }) {
  const { t } = useI18n();
  const [now] = useState(() => new Date());
  const trend = marketTrend(report, now);
  if (!trend) return null;
  const { series, currency, scale, notDrawn, otherCurrency, moreSeries, today } = trend;
  const unit = `${t(scale === "billion" ? "chart.billion" : "chart.million")} ${currency}`;
  const years = series.flatMap((s) => s.points.map((p) => p.year));
  const first = Math.min(...years, Math.floor(today));
  const last = Math.max(...years, Math.ceil(today));
  const { max, ticks } = niceScale(Math.max(...series.flatMap((s) => s.points.map((p) => p.value))));
  const x = (year: number) => 60 + ((year - first) / Math.max(last - first, 1)) * 580;
  const y = (v: number) => 180 - (v / max) * 150;
  const yearTicks = [...new Set(years)].sort((a, z) => a - z);
  const all = series.flatMap((s, si) => s.points.map((p) => ({ ...p, si })));
  // A value label moves beside its point when another point of the same year is close by.
  const crowded = (p: (typeof all)[number]) => all.some((q) => q !== p && q.year === p.year && Math.abs(y(q.value) - y(p.value)) < 16 && q.si < p.si);

  return (
    <figure className="mb-4">
      <svg viewBox="0 0 680 220" className="w-full" role="img" aria-label={t("chart.trendLabel", { unit })}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={50} x2={660} y1={y(v)} y2={y(v)} className="stroke-border" strokeDasharray={v === 0 ? undefined : "2 3"} strokeWidth={0.5} />
            <text x={44} y={y(v)} textAnchor="end" dominantBaseline="central" className="fill-muted-foreground text-[11px]">
              {v}
            </text>
          </g>
        ))}
        {yearTicks.map((yr) => (
          <text key={yr} x={x(yr)} y={200} textAnchor="middle" className="fill-muted-foreground text-[11px]">
            {yr}
          </text>
        ))}
        <line x1={x(today)} x2={x(today)} y1={24} y2={180} className="stroke-muted-foreground" strokeWidth={0.6} />
        <text x={x(today) + 4} y={30} className="fill-muted-foreground text-[10px]">
          {t("chart.today")}
        </text>
        {series.map((s, si) => {
          const c = LINE_COLOURS[si % LINE_COLOURS.length];
          return (
            <g key={`${s.name}-${si}`}>
              <title>{s.name}</title>
              {s.points.slice(1).map((p, k) => {
                const from = s.points[k];
                const line = (x1: number, y1: number, x2: number, y2: number, dashed: boolean, key: string) => (
                  <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} stroke={c} strokeWidth={2} strokeDasharray={dashed ? "5 4" : undefined} />
                );
                // Solid up to today, dashed after it: the part after today is a projection.
                if (!from.projected && p.projected && today > from.year && today < p.year) {
                  const f = (today - from.year) / (p.year - from.year);
                  const midY = y(from.value + f * (p.value - from.value));
                  return (
                    <g key={p.year}>
                      {line(x(from.year), y(from.value), x(today), midY, false, "past")}
                      {line(x(today), midY, x(p.year), y(p.value), true, "future")}
                    </g>
                  );
                }
                return line(x(from.year), y(from.value), x(p.year), y(p.value), p.projected, String(p.year));
              })}
              {s.points.map((p) => {
                const pt = all.find((q) => q.si === si && q.year === p.year)!;
                const side = crowded(pt);
                return (
                  <g key={p.year}>
                    <circle cx={x(p.year)} cy={y(p.value)} r={4.5} fill={p.projected ? "var(--card)" : c} stroke={c} strokeWidth={2} />
                    <text x={side ? x(p.year) + 9 : x(p.year)} y={side ? y(p.value) : y(p.value) - 10} textAnchor={side ? "start" : "middle"} dominantBaseline={side ? "central" : undefined} fill={c} className="text-[11px] font-medium">
                      {p.value}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {series.map((s, si) => (
          <span key={`${s.name}-${si}`} className="flex max-w-full items-center gap-1.5" title={s.name}>
            <i className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: LINE_COLOURS[si % LINE_COLOURS.length] }} aria-hidden="true" />
            <span className="truncate">{s.name}</span>
          </span>
        ))}
        <span>{t("chart.projection")}</span>
        <span>{t("chart.estimates", { unit })}</span>
        {otherCurrency > 0 && <span>{t("chart.otherCurrency", { n: otherCurrency })}</span>}
        {moreSeries > 0 && <span>{t("chart.moreLines", { n: moreSeries })}</span>}
        <ChartSources facts={series.flatMap((s) => s.points.map((p) => p.fact))} report={report} />
      </figcaption>
      {notDrawn.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">{t("chart.notDrawn")}</span>
          {notDrawn.map((f, i) => (
            <span key={i} className="flex items-center gap-1 rounded-md border px-2 py-0.5">
              {f.label}: {f.amount ?? "?"} {f.unit}
              {f.year ? ` (${f.year})` : ""}
              <ChartSources facts={[f.fact]} report={report} bare />
            </span>
          ))}
        </div>
      )}
    </figure>
  );
}

/**
 * The shares and growth rates the trends state, each with its source: a line for
 * a trend whose source gives the percentage for several years, bars for single
 * percentages (one 0 to 100 scale each).
 */
export function TrendFigures({ report }: { report: MarketReport }) {
  const chart = trendCharts(report);
  if (!chart) return null;
  return (
    <>
      {chart.lines.length > 0 && <TrendLines report={report} chart={chart} />}
      {chart.bars.length > 0 && <TrendBars report={report} chart={chart} />}
    </>
  );
}

type TrendChartsData = NonNullable<ReturnType<typeof trendCharts>>;

function TrendLines({ report, chart }: { report: MarketReport; chart: TrendChartsData }) {
  const { t, language } = useI18n();
  const { lines, lineMax: max, lineTicks: ticks, years } = chart;
  const format = (v: number) => `${v.toLocaleString(localeOf(language), { maximumFractionDigits: 1 })}%`;
  const first = years[0];
  const last = years[years.length - 1];
  // The first year sits clear of the axis labels, so its value label does not touch them.
  const x = (year: number) => 90 + ((year - first) / Math.max(last - first, 1)) * 550;
  const y = (v: number) => 180 - (v / max) * 150;
  const all = lines.flatMap((l, li) => l.points.map((p) => ({ ...p, li })));
  // A value label moves beside its point when another line's point of the same year is close by.
  const crowded = (p: (typeof all)[number]) => all.some((q) => q.li !== p.li && q.year === p.year && Math.abs(y(q.value) - y(p.value)) < 16 && q.li < p.li);
  return (
    <figure className="mb-4">
      <svg viewBox="0 0 680 220" className="w-full" role="img" aria-label={t("chart.trendLinesLabel")}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={50} x2={660} y1={y(v)} y2={y(v)} className="stroke-border" strokeDasharray={v === 0 ? undefined : "2 3"} strokeWidth={0.5} />
            <text x={44} y={y(v)} textAnchor="end" dominantBaseline="central" className="fill-muted-foreground text-[11px]">
              {v}%
            </text>
          </g>
        ))}
        {years.map((yr) => (
          <text key={yr} x={x(yr)} y={200} textAnchor="middle" className="fill-muted-foreground text-[11px]">
            {yr}
          </text>
        ))}
        {lines.map((l, li) => {
          const c = LINE_COLOURS[li % LINE_COLOURS.length];
          return (
            <g key={`${l.fact.id}-${li}`}>
              <title>{l.fact.claim}</title>
              <polyline points={l.points.map((p) => `${x(p.year)},${y(p.value)}`).join(" ")} fill="none" stroke={c} strokeWidth={2} />
              {l.points.map((p) => {
                const side = crowded({ ...p, li });
                return (
                  <g key={p.year}>
                    <circle cx={x(p.year)} cy={y(p.value)} r={4.5} fill={c} />
                    <text x={side ? x(p.year) + 9 : x(p.year)} y={side ? y(p.value) : y(p.value) - 10} textAnchor={side ? "start" : "middle"} dominantBaseline={side ? "central" : undefined} fill={c} className="text-[11px] font-medium">
                      {format(p.value)}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {lines.map((l, li) => (
          <span key={`${l.fact.id}-${li}`} className="flex max-w-full items-center gap-1.5" title={l.fact.claim}>
            <i className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: LINE_COLOURS[li % LINE_COLOURS.length] }} aria-hidden="true" />
            <span className="truncate">{l.label}</span>
            <ChartSources facts={[l.fact]} report={report} bare />
          </span>
        ))}
        <span>{t("chart.trendLinesNote")}</span>
      </figcaption>
    </figure>
  );
}

function TrendBars({ report, chart }: { report: MarketReport; chart: TrendChartsData }) {
  const { t, language } = useI18n();
  const { bars, barMax: max, barTicks: ticks } = chart;
  const format = (v: number) => `${v.toLocaleString(localeOf(language), { maximumFractionDigits: 1 })}%`;
  const number = new Map(report.sources.map((s, i) => [s.id, i + 1]));
  return (
    <figure className="mb-4">
      <div role="img" aria-label={t("chart.trendBarsLabel")} className="space-y-2">
        {bars.map((b, i) => (
          <div key={`${b.fact.id}-${i}`} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_4.5rem] items-center gap-3 text-sm">
            <span className="truncate" title={b.fact.claim}>
              {b.label}
              {b.year ? <span className="text-muted-foreground"> ({b.year})</span> : null}
            </span>
            <span className="relative h-3.5 rounded bg-muted">
              <span className="absolute inset-y-0 left-0 rounded bg-[#7F77DD]" style={{ width: `${(b.value / max) * 100}%` }} />
            </span>
            <span className="text-right tabular-nums">
              {format(b.value)}
              <sup className="ml-0.5 text-[10px] text-muted-foreground">{b.fact.sourceIds.map((id) => number.get(id)).filter(Boolean).join(",")}</sup>
            </span>
          </div>
        ))}
        <div className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_4.5rem] gap-3 text-[11px] text-muted-foreground">
          <span />
          <span className="relative h-4">
            {ticks.map((v) => (
              <span key={v} className="absolute -translate-x-1/2" style={{ left: `${(v / max) * 100}%` }}>
                {v}%
              </span>
            ))}
          </span>
          <span />
        </div>
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>{t("chart.trendBarsNote")}</span>
        <ChartSources facts={bars.map((b) => b.fact)} report={report} />
      </figcaption>
    </figure>
  );
}
