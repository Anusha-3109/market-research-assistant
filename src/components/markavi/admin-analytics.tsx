"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import { ChartCard, DataTable, HBars } from "@/components/markavi/admin-charts";
import type { Analytics, Group } from "@/lib/admin/analytics";
import { RANGES, type Range } from "@/lib/admin/dashboard";
import { countryNameIn } from "@/lib/agent/countries";
import { modelLabel } from "@/lib/agent/models";
import { isLanguage, localeOf } from "@/lib/i18n/languages";
import type { MessageKey } from "@/lib/i18n/translate";

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/** Settings, Admin, Analytics (the owner only): whether accounts come back, where runs drop out, what is researched, cost and quality by model. */
export function AdminAnalytics() {
  const { t, language } = useI18n();
  const [range, setRange] = useState<Range>(30);
  const [data, setData] = useState<Analytics | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/admin/analytics?range=${range}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json: { analytics: Analytics }) => {
        if (!live) return;
        setData(json.analytics);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [range]);

  const locale = localeOf(language);
  const num = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 0 });
  const dec = (n: number | null) => (n === null ? "–" : n.toLocaleString(locale, { maximumFractionDigits: 1 }));
  const pctOf = (n: number | null) => (n === null ? "–" : `${n}%`);
  const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–");
  const money = (n: number | null) => (n === null ? "–" : `$${n.toFixed(n > 0 && n < 0.1 ? 3 : 2)}`);

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="font-medium">{t("an.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("an.intro")}</p>
      </div>
      <div className="flex gap-1" role="group" aria-label={t("dash.range")}>
        {RANGES.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={range === r}
            onClick={() => setRange(r)}
            className={`rounded-md border px-2.5 py-1 text-xs ${range === r ? "border-foreground/40 bg-muted font-medium" : "text-muted-foreground hover:text-foreground"}`}
          >
            {t(`dash.range.${r}` as MessageKey)}
          </button>
        ))}
      </div>
    </div>
  );

  if (!data) {
    return (
      <section className="space-y-4">
        {header}
        <p className="text-sm text-muted-foreground">{failed ? t("dash.failed") : t("dash.loading")}</p>
      </section>
    );
  }

  const a = data;
  const steps: [string, number][] = [
    [t("an.step.started"), a.funnel.started],
    [t("an.step.pastReview"), a.funnel.pastReview],
    [t("an.step.saved"), a.funnel.saved],
    [t("an.step.asked"), a.funnel.asked],
    [t("an.step.rated"), a.funnel.rated],
  ];
  const countryLabel = (key: string) => (key === "other" ? t("an.other") : countryNameIn(key, locale));
  const modeLabel = (key: string) => (key === "market" ? t("start.market") : key === "deep_dive" ? t("start.deepDive") : key);
  const languageLabel = (key: string) => (isLanguage(key) ? t(`lang.name.${key}` as MessageKey) : key);
  const reasonLabel = (key: string) => {
    const label = t(`rating.reason.${key}` as MessageKey);
    return label === `rating.reason.${key}` ? key : label;
  };
  const groupCard = (title: string, column: string, groups: Group[], label: (key: string) => string, note?: string) => (
    <ChartCard
      title={title}
      note={note}
      table={{ columns: [column, t("an.runs"), t("an.saved"), t("an.savedPct")], rows: groups.map((g) => [label(g.key), g.runs, g.saved, share(g.saved, g.runs)]) }}
    >
      <HBars rows={groups.map((g) => ({ label: label(g.key), value: g.runs }))} failedLabel="" />
    </ChartCard>
  );

  return (
    <section className="space-y-4">
      {header}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={t("an.active")} value={num(a.kpi.activeAccounts)} />
        <Tile label={t("an.returning")} value={pctOf(a.kpi.returningPct)} note={t("an.returningNote")} />
        <Tile label={t("an.costPerSaved")} value={money(a.kpi.costPerSavedUsd)} note={t("an.median")} />
        <Tile label={t("an.thumbsUp")} value={pctOf(a.kpi.thumbsUpPct)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={t("an.funnel")}
          note={t("an.funnelNote")}
          table={{ columns: [t("an.step"), t("an.runs"), t("an.ofStarted")], rows: steps.map(([label, n]) => [label, n, share(n, a.funnel.started)]) }}
        >
          {a.funnel.started === 0 ? (
            <HBars rows={[]} failedLabel="" />
          ) : (
            <ul className="space-y-1.5">
              {steps.map(([label, n]) => (
                <li key={label} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2 text-xs">
                  <span className="truncate" title={label}>
                    {label}
                  </span>
                  <span className="flex h-3 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
                    <span style={{ width: `${(n / a.funnel.started) * 100}%`, background: "#2a78d6" }} />
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {num(n)} · {share(n, a.funnel.started)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ChartCard>
        {groupCard(t("an.countries"), t("an.country"), a.countries, countryLabel, t("an.countriesNote"))}
        {groupCard(t("an.modes"), t("an.mode"), a.modes, modeLabel)}
        {groupCard(t("an.languages"), t("an.language"), a.languages, languageLabel)}
      </div>

      <figure className="min-w-0 rounded-xl border bg-card p-4 shadow-sm">
        <figcaption className="mb-2 text-sm font-medium">{t("an.models")}</figcaption>
        {a.models.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("dash.nothingYet")}</p>
        ) : (
          <DataTable
            table={{
              columns: [t("an.model"), t("an.runs"), t("an.saved"), t("an.costPerSaved"), t("an.pricesFound"), t("an.sources"), t("an.ratings"), t("an.thumbsUp")],
              rows: a.models.map((m) => [modelLabel(m.model), m.runs, m.saved, money(m.costPerSavedUsd), pctOf(m.pricesFoundPct), dec(m.sourcesPerReport), m.ratings, pctOf(m.thumbsUpPct)]),
            }}
          />
        )}
        <p className="mt-2 text-xs text-muted-foreground">{t("an.modelsNote")}</p>
      </figure>

      <ChartCard
        title={t("an.reasons")}
        note={t("an.ratingsLine", { rUp: num(a.ratings.reports.up), rDown: num(a.ratings.reports.down), aUp: num(a.ratings.answers.up), aDown: num(a.ratings.answers.down) })}
        table={{ columns: [t("an.reason"), t("an.count")], rows: a.reasons.map((r) => [reasonLabel(r.reason), r.count]) }}
      >
        <HBars rows={a.reasons.map((r) => ({ label: reasonLabel(r.reason), value: r.count }))} failedLabel="" />
      </ChartCard>
    </section>
  );
}
