"use client";

import { useI18n, useT } from "@/components/i18n-provider";
import { localeOf } from "@/lib/i18n/languages";
import { euEntryText, euNoneText } from "@/lib/report/eu-text";
import { Badge } from "@/components/ui/badge";
import { ChartTableToggle } from "@/components/markavi/chart-table-toggle";
import { CompetitorCards } from "@/components/markavi/competitor-cards";
import { FactNote } from "@/components/markavi/fact-note";
import { nameKey } from "@/lib/report/changes";
import { LinkPreview } from "@/components/markavi/link-preview";
import { OldBadge } from "@/components/markavi/source-age";
import { hasPriceChart, hasRevenueChart, hasTrendChart, MarketTrendChart, PriceLadder, RelationshipMap, RevenueBars, TrendFigures } from "@/components/markavi/report-charts";
import { trendCharts } from "@/lib/report/charts";
import type { MessageKey } from "@/lib/i18n/translate";
import type { Analysis, DeepDiveReport, Fact, MarketReport, Report, Source, Trend } from "@/lib/report/schema";

/**
 * A report, section by section. Every fact shows the number of its source
 * ([1], [2]: its place in the source list), with a preview card of the source
 * and its quote on hover or keyboard focus; analysis
 * and estimates are labelled as such.
 */

function useNumbers(report: Report) {
  const number = new Map(report.sources.map((s, i) => [s.id, i + 1]));
  const source = new Map(report.sources.map((s) => [s.id, s]));
  return { number, source };
}

export function Cite({ fact, report }: { fact: Fact; report: Report }) {
  const t = useT();
  const { number, source } = useNumbers(report);
  return (
    <>
      {fact.sourceIds.map((id) => {
        const s = source.get(id);
        return s ? (
          <LinkPreview key={id} source={s} runId={report.runId} quote={fact.quote} aria-label={t("report.citeLabel", { n: number.get(id) ?? "", quote: fact.quote, title: s.title })} className="ml-0.5 align-super text-[11px] text-blue-700 hover:underline dark:text-blue-400">
            [{number.get(id)}]
          </LinkPreview>
        ) : null;
      })}
      <OldBadge fact={fact} report={report} />
      <FactNote fact={fact} />
    </>
  );
}

function TrendList({ trends, report }: { trends: Trend[]; report: Report }) {
  return (
    <ul className="space-y-1.5 text-sm">
      {trends.map((trend) => (
        <li key={trend.id}>
          {trend.claim}
          <Cite fact={trend} report={report} />
        </li>
      ))}
    </ul>
  );
}

/** A chart with a Table switch when there is something to draw; otherwise the list alone. */
function ChartOrTable({ chart, children }: { chart: React.ReactNode; children: React.ReactNode }) {
  const t = useT();
  return chart ? <ChartTableToggle labels={{ chart: t("eval.view.chart"), table: t("eval.view.table") }} chart={chart} table={children} /> : <>{children}</>;
}

function Section({ title, children, empty }: { title: string; children: React.ReactNode; empty?: boolean }) {
  const t = useT();
  return (
    <section className="py-3">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {empty ? <p className="text-sm text-muted-foreground">{t("common.nothingFound")}</p> : children}
    </section>
  );
}

function AnalysisList({ items, report }: { items: Analysis[]; report: Report }) {
  const t = useT();
  const { number } = useNumbers(report);
  const factSource = new Map<string, string[]>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.kind === "fact") factSource.set(String(o.id), o.sourceIds as string[]);
      Object.values(o).forEach(walk);
    }
  };
  walk(report.body);
  return (
    <ul className="space-y-2">
      {items.map((a) => {
        const refs = [...new Set(a.basedOn.flatMap((id) => factSource.get(id) ?? []).map((s) => number.get(s)))].filter(Boolean);
        return (
          <li key={a.id} className="flex items-start gap-2 text-sm">
            <Badge variant="outline" className="mt-0.5 shrink-0 text-[10px]">
              {t("report.analysis")}
            </Badge>
            <span>
              {a.text}
              {refs.length > 0 && <span className="ml-1 text-[11px] text-muted-foreground">{t("report.restsOn", { refs: refs.map((n) => `[${n}]`).join(" ") })}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The first sentences the report quotes from each source, for its link preview. */
function firstQuotes(report: Report): Map<string, string> {
  const quotes = new Map<string, string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.kind === "fact" && typeof o.quote === "string" && Array.isArray(o.sourceIds)) {
        for (const id of o.sourceIds as string[]) if (!quotes.has(id)) quotes.set(id, o.quote);
      }
      Object.values(o).forEach(walk);
    }
  };
  walk(report.body);
  return quotes;
}

export function SourcesList({ report }: { report: Report }) {
  const t = useT();
  const quotes = firstQuotes(report);
  return (
    <ol className="space-y-2 text-sm">
      {report.sources.map((s: Source, i) => (
        <li key={s.id} className="flex gap-2">
          <span className="w-6 shrink-0 text-muted-foreground">[{i + 1}]</span>
          <span className="min-w-0">
            <LinkPreview source={s} runId={report.runId} quote={quotes.get(s.id)} className="break-words hover:underline">
              {s.title}
            </LinkPreview>
            <span className="ml-2 text-xs text-muted-foreground">{s.site}</span>
            {s.official && (
              <Badge variant="secondary" className="ml-2 text-[10px]">
                {s.type === "sec_filing" || s.type === "earnings_release" ? t("report.officialFiling") : t("report.ownWebsite")}
              </Badge>
            )}
            {s.type === "eu_project" && (
              <Badge variant="secondary" className="ml-2 text-[10px]">
                {t("report.euDatabase")}
              </Badge>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** EU-funded research projects of the report's companies (CORDIS). Not shown for reports made before it existed. */
function EuFundingSection({ report }: { report: Report }) {
  const { t, language } = useI18n();
  const section = report.body.euFunding;
  if (!section) return null;
  const none = euNoneText(section, t);
  if (!section.entries.length && !none) return null;
  return (
    <Section title={t("report.euFunding")}>
      <p className="mb-2 text-xs text-muted-foreground">{t("report.euIntro")}</p>
      {none ? (
        <p className="text-sm text-muted-foreground">{none}</p>
      ) : (
        <ul className="space-y-3 text-sm">
          {section.entries.map((e) => {
            const text = euEntryText(e, t, localeOf(language));
            return (
              <li key={e.fact.id}>
                <p className="font-medium">{text.project}</p>
                <p>
                  {text.line}
                  <Cite fact={e.fact} report={report} />
                </p>
                {text.partners && <p className="text-xs text-muted-foreground">{text.partners}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function MarketBody({ report }: { report: MarketReport }) {
  const t = useT();
  const b = report.body;
  const name = (id: string) => b.competitors.find((c) => c.id === id)?.name ?? id;
  const trendChart = trendCharts(report);
  return (
    <div className="divide-y">
      <Section title={t("report.overview")} empty={b.overview.length === 0}>
        <AnalysisList items={b.overview.filter((x): x is Analysis => x.kind === "analysis")} report={report} />
      </Section>
      <Section title={t("report.competitors")} empty={b.competitors.length === 0}>
        <CompetitorCards report={report} />
        {b.competitors.some((c) => !c.included) && (
          // The companies looked at and left out stay one line until you open it.
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">
              {t("report.leftOut", { n: b.competitors.filter((c) => !c.included).length })}
            </summary>
            <ul className="mt-2 space-y-1.5">
              {b.competitors
                .filter((c) => !c.included)
                .map((c) => (
                  <li key={c.id} className="text-muted-foreground">
                    <s>{c.name}</s> — {c.droppedReason}
                  </li>
                ))}
            </ul>
          </details>
        )}
      </Section>
      <Section title={t("report.prices")} empty={b.prices.length === 0}>
        <ChartOrTable chart={hasPriceChart(report) ? <PriceLadder report={report} /> : null}>
        <ul className="space-y-1.5 text-sm">
          {b.prices.map((p, i) => (
            <li key={i}>
              {name(p.competitorId)}:{" "}
              {p.status === "found" ? (
                <>
                  {p.plan} · {p.amount} {p.currency} {p.period?.replace("per_", "per ").replace("_", " ")}
                  {p.fact && <Cite fact={p.fact} report={report} />}
                </>
              ) : (
                <span className="text-muted-foreground">{t("report.priceNotFound")}</span>
              )}
            </li>
          ))}
        </ul>
        </ChartOrTable>
      </Section>
      <Section title={t("report.marketSize")} empty={b.marketFigures.length === 0}>
        <ChartOrTable chart={hasTrendChart(report) ? <MarketTrendChart report={report} /> : null}>
        <ul className="space-y-1.5 text-sm">
          {b.marketFigures.map((m, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span>
                {m.label}: {m.amount ?? "?"} {m.unit}
                {m.year ? ` (${m.year})` : ""}
                <Cite fact={m.fact} report={report} />
              </span>
              <Badge variant="outline" className="text-[10px]">
                {t("report.estimateByOthers")}
              </Badge>
            </li>
          ))}
        </ul>
        </ChartOrTable>
      </Section>
      <EuFundingSection report={report} />
      <Section title={t("report.trends")} empty={b.trends.length === 0}>
        {/* Trends that state a percentage are drawn; the others stay as sentences under the chart. */}
        <ChartOrTable
          chart={
            trendChart ? (
              <>
                <TrendFigures report={report} />
                <TrendList trends={trendChart.withoutFigure} report={report} />
              </>
            ) : null
          }
        >
          <TrendList trends={b.trends} report={report} />
        </ChartOrTable>
      </Section>
      {(["strengths", "weaknesses", "opportunities", "threats"] as const).map((k) => (
        <Section key={k} title={t(`report.swot.${k}` as MessageKey)} empty={b.swot[k].length === 0}>
          <AnalysisList items={b.swot[k]} report={report} />
        </Section>
      ))}
    </div>
  );
}

function DeepDiveBody({ report }: { report: DeepDiveReport }) {
  const t = useT();
  const b = report.body;
  const groups = (["competitor", "partner", "supplier", "customer"] as const).map((t) => [t, b.relationships.filter((r) => r.type === t)] as const);
  return (
    <div className="divide-y">
      <Section title={`${b.company.name} (${b.company.ticker})`}>
        <p className="text-sm text-muted-foreground">{t("report.deepIntro", { market: b.company.market })}</p>
      </Section>
      <Section title={t("report.revenue")} empty={b.revenue.length === 0}>
        <ChartOrTable chart={hasRevenueChart(report) ? <RevenueBars report={report} /> : null}>
        <ul className="space-y-1.5 text-sm">
          {b.revenue.map((r) => (
            <li key={r.fact.id} className="flex flex-wrap items-center gap-2">
              <span>
                {r.period}: {r.label} ${r.amount}M<Cite fact={r.fact} report={report} />
              </span>
              {r.type === "one_off" && <Badge className="text-[10px]">{t("report.oneOff")}</Badge>}
            </li>
          ))}
          {b.derived.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2">
              <span>
                {d.claim}: <span className="font-medium">${d.amount}M</span>
              </span>
              <Badge variant="outline" className="text-[10px]">
                {t("report.workedOut", { formula: d.formula })}
              </Badge>
            </li>
          ))}
        </ul>
        </ChartOrTable>
      </Section>
      {b.relationships.length > 0 && (
        <Section title={t("report.relationshipsAtGlance")}>
          <RelationshipMap report={report} />
        </Section>
      )}
      {groups.map(([type, list]) => (
        <Section key={type} title={t(`report.group.${type}` as MessageKey)} empty={list.length === 0}>
          <ul className="space-y-1.5 text-sm">
            {list.map((r) => (
              <li key={r.fact.id} data-find={nameKey(r.company)}>
                <span className="font-medium">{r.company}</span>
                {r.note ? <span className="text-muted-foreground"> — {r.note}</span> : null}
                <Cite fact={r.fact} report={report} />
              </li>
            ))}
          </ul>
        </Section>
      ))}
      <Section title={t("review.customerWins")} empty={b.customerWins.length === 0}>
        <ul className="space-y-1.5 text-sm">
          {b.customerWins.map((w) => (
            <li key={w.fact.id} data-find={w.customerName ? nameKey(w.customerName) : undefined}>
              {w.customerName ?? <span className="italic">{w.customerDescription} {t("review.notNamed")}</span>}: {w.product}
              <Cite fact={w.fact} report={report} />
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t("report.events")} empty={b.events.length === 0}>
        <ul className="space-y-1.5 text-sm">
          {b.events.map((e) => (
            <li key={e.fact.id}>
              <span className="text-muted-foreground">{e.date}</span> {e.fact.claim}
              <Cite fact={e.fact} report={report} />
            </li>
          ))}
        </ul>
      </Section>
      <EuFundingSection report={report} />
      <Section title={t("report.smallCompany")} empty={b.openings.smallCompany.length === 0}>
        <AnalysisList items={b.openings.smallCompany} report={report} />
      </Section>
      <Section title={t("report.largeOnly")} empty={b.openings.largeCompanyOnly.length === 0}>
        <AnalysisList items={b.openings.largeCompanyOnly} report={report} />
      </Section>
      <Section title={t("report.risks")} empty={b.risks.length === 0}>
        <AnalysisList items={b.risks} report={report} />
      </Section>
    </div>
  );
}

export function ReportView({ report }: { report: Report }) {
  return report.mode === "market" ? <MarketBody report={report} /> : <DeepDiveBody report={report} />;
}
