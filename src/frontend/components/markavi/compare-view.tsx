"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { Cite } from "@/frontend/components/markavi/report-view";
import { api } from "@/frontend/lib/client/api";
import { localeOf } from "@/backend/i18n/languages";
import type { MessageKey } from "@/backend/i18n/translate";
import type { Comparison, DeepDiveComparison, MarketComparison, Named, PriceRange } from "@/backend/report/compare";
import type { Report } from "@/backend/report/schema";

type Loaded = { a: Report; b: Report; comparison: Comparison };

const period = (p: string | null) => (p ? p.replace("per_", "per ").replace("_", " ") : "");

/** Two saved reports side by side. Every value is cited in its own report. */
export function CompareView({ a, b }: { a: string; b: string }) {
  const { t, language } = useI18n();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .compare(a, b)
      .then((d) => alive && setData(d))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [a, b]);

  if (failed) return <p role="alert" className="text-sm text-destructive">{t("compare.failed")}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;

  const num = (n: number) => n.toLocaleString(localeOf(language), { maximumFractionDigits: 2 });
  const date = (at: string) => new Date(at).toLocaleDateString(localeOf(language), { day: "numeric", month: "short", year: "numeric" });
  const heading = (r: Report) => (
    <div>
      <Link href={`/runs/${encodeURIComponent(r.runId)}`} className="font-semibold hover:underline">
        {r.title}
      </Link>
      <p className="text-xs text-muted-foreground">{date(r.createdAt)}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-semibold">{t("compare.title")}</h1>
        <p className="mt-1 text-xs text-muted-foreground">{t("compare.note")}</p>
      </header>
      <div className="surface-card divide-y px-5">
        <Row a={heading(data.a)} b={heading(data.b)} />
        {data.comparison.mode === "market" ? (
          <MarketRows c={data.comparison} a={data.a} b={data.b} num={num} />
        ) : (
          <DeepDiveRows c={data.comparison} a={data.a} b={data.b} num={num} />
        )}
      </div>
    </div>
  );
}

/** One row: a title across, then the two reports' values in two columns (stacked on a phone). */
function Row({ title, a, b, children }: { title?: string; a?: ReactNode; b?: ReactNode; children?: ReactNode }) {
  return (
    <section className="py-4">
      {title && <h2 className="mb-2 text-sm font-semibold">{title}</h2>}
      {children}
      {(a || b) && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="min-w-0 text-sm">{a}</div>
          <div className="min-w-0 border-t pt-3 text-sm md:border-t-0 md:border-l md:pt-0 md:pl-4">{b}</div>
        </div>
      )}
    </section>
  );
}

const Empty = ({ text }: { text: string }) => <p className="text-muted-foreground">{text}</p>;

function NamedList({ items, report }: { items: Named[]; report: Report }) {
  return (
    <ul className="space-y-1">
      {items.map((c) => (
        <li key={c.name}>
          {c.name}
          {c.fact && <Cite fact={c.fact} report={report} />}
        </li>
      ))}
    </ul>
  );
}

function Ranges({ ranges, report, num }: { ranges: PriceRange[]; report: Report; num: (n: number) => string }) {
  const { t } = useI18n();
  if (!ranges.length) return <Empty text={t("compare.noPrices")} />;
  return (
    <ul className="space-y-2">
      {ranges.map((r) => (
        <li key={`${r.currency}|${r.period}`}>
          <span className="font-medium">
            {r.min.amount === r.max.amount ? num(r.min.amount) : `${num(r.min.amount)}–${num(r.max.amount)}`} {r.currency} {period(r.period)}
          </span>
          <span className="ml-1 text-xs text-muted-foreground">({t("compare.plans", { n: r.plans })})</span>
          <p className="text-xs text-muted-foreground">
            {t("compare.lowest", { plan: `${r.min.competitor} · ${r.min.plan}` })}
            {r.min.fact && <Cite fact={r.min.fact} report={report} />}
            {r.plans > 1 && (
              <>
                {" · "}
                {t("compare.highest", { plan: `${r.max.competitor} · ${r.max.plan}` })}
                {r.max.fact && <Cite fact={r.max.fact} report={report} />}
              </>
            )}
          </p>
        </li>
      ))}
    </ul>
  );
}

function MarketRows({ c, a, b, num }: { c: MarketComparison; a: Report; b: Report; num: (n: number) => string }) {
  const { t } = useI18n();
  const figures = (list: MarketComparison["figures"]["a"], report: Report) =>
    list.length ? (
      <ul className="space-y-1">
        {list.map((m) => (
          <li key={m.fact.id}>
            {m.label}: <span className="font-medium">{m.amount === null ? "?" : num(m.amount)} {m.unit}</span>
            {m.year ? ` (${m.year})` : ""}
            <Cite fact={m.fact} report={report} />
          </li>
        ))}
      </ul>
    ) : (
      <Empty text={t("compare.noFigures")} />
    );
  return (
    <>
      {c.competitors.shared.length ? (
        <Row
          title={t("compare.sharedCompetitors", { n: c.competitors.shared.length })}
          a={<NamedList items={c.competitors.shared.map((x) => x.a)} report={a} />}
          b={<NamedList items={c.competitors.shared.map((x) => x.b)} report={b} />}
        />
      ) : (
        <Row title={t("compare.sharedCompetitors", { n: 0 })}>
          <p className="text-sm text-muted-foreground">{t("compare.noShared")}</p>
        </Row>
      )}
      <Row
        title={t("compare.onlyIn")}
        a={c.competitors.onlyA.length ? <NamedList items={c.competitors.onlyA} report={a} /> : <Empty text={t("compare.none")} />}
        b={c.competitors.onlyB.length ? <NamedList items={c.competitors.onlyB} report={b} /> : <Empty text={t("compare.none")} />}
      />
      <Row title={t("compare.priceRange")} a={<Ranges ranges={c.prices.a} report={a} num={num} />} b={<Ranges ranges={c.prices.b} report={b} num={num} />}>
        <p className="mb-2 text-xs text-muted-foreground">{t("compare.noConversion")}</p>
      </Row>
      <Row title={t("compare.marketSize")} a={figures(c.figures.a, a)} b={figures(c.figures.b, b)} />
    </>
  );
}

function DeepDiveRows({ c, a, b, num }: { c: DeepDiveComparison; a: Report; b: Report; num: (n: number) => string }) {
  const { t } = useI18n();
  const revenue = (r: DeepDiveComparison["latestRevenue"]["a"], report: Report) =>
    r ? (
      <p>
        {r.period} · {r.label}: <span className="font-medium">{num(r.amount)} {r.unit}</span>
        <Cite fact={r.fact} report={report} />
      </p>
    ) : (
      <Empty text={t("compare.noRevenue")} />
    );
  const wins = (list: DeepDiveComparison["customerWins"]["a"], report: Report) =>
    list.length ? (
      <ul className="space-y-1">
        {list.map((w) => (
          <li key={w.fact.id}>
            <span className="font-medium">{w.customerName ?? w.customerDescription}</span> · {w.product}
            <Cite fact={w.fact} report={report} />
          </li>
        ))}
      </ul>
    ) : (
      <Empty text={t("compare.none")} />
    );
  const events = (list: DeepDiveComparison["recentEvents"]["a"], report: Report) =>
    list.length ? (
      <ul className="space-y-1">
        {list.map((e) => (
          <li key={e.fact.id}>
            <span className="text-muted-foreground">{e.date}</span> {e.fact.claim}
            <Cite fact={e.fact} report={report} />
          </li>
        ))}
      </ul>
    ) : (
      <Empty text={t("compare.none")} />
    );
  const related = (side: "a" | "b", report: Report) => (
    <ul className="space-y-1">
      {c.sharedRelationships.map((s) => (
        <li key={s.company}>
          <span className="font-medium">{s[side].company}</span> <span className="text-muted-foreground">({t(`report.group.${s[side].type}` as MessageKey)})</span>
          <Cite fact={s[side].fact} report={report} />
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <Row title={t("compare.latestRevenue")} a={revenue(c.latestRevenue.a, a)} b={revenue(c.latestRevenue.b, b)} />
      {c.sharedRelationships.length ? (
        <Row title={t("compare.sharedCompanies", { n: c.sharedRelationships.length })} a={related("a", a)} b={related("b", b)} />
      ) : (
        <Row title={t("compare.sharedCompanies", { n: 0 })}>
          <p className="text-sm text-muted-foreground">{t("compare.noShared")}</p>
        </Row>
      )}
      <Row title={t("compare.customerWins")} a={wins(c.customerWins.a, a)} b={wins(c.customerWins.b, b)} />
      <Row title={t("compare.recentEvents")} a={events(c.recentEvents.a, a)} b={events(c.recentEvents.b, b)} />
    </>
  );
}
