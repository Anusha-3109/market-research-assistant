"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import { ChartCard, HBars, LineChart, StackedBars, type Series } from "@/components/markavi/admin-charts";
import { THRESHOLDS } from "@/lib/admin/alerts";
import { RANGES, type Dashboard, type Range } from "@/lib/admin/dashboard";
import type { ServicesStatus } from "@/lib/admin/services";
import type { MessageKey } from "@/lib/i18n/translate";
import { localeOf } from "@/lib/i18n/languages";

const BLUE = "#2a78d6";
const GREY = "#898781";
const AMBER = "#eda100";
const RED = "#e34948";
const ORANGE = "#eb6834";
const GREEN = "#1baf7a";
const VIOLET = "#6250d6";
const LIGHT = "#b9b6ad";

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function ServiceRow({ ok, children }: { ok: boolean | null; children: React.ReactNode }) {
  const mark = ok === null ? "–" : ok ? "✓" : "!";
  const color = ok === null ? "text-muted-foreground" : ok ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400";
  return (
    <li className="flex gap-2">
      <span aria-hidden="true" className={`w-3 font-semibold ${color}`}>
        {mark}
      </span>
      <span>{children}</span>
    </li>
  );
}

/** Settings, Admin, Dashboard (the owner only): runs, run time, tool calls, input check, errors, tokens, cost and credits for 7 days to a year. */
export function AdminDashboard({ limits }: { limits: { searches: number; pageReads: number; minutes: number; runsPerDay: number; costPerDay: number } }) {
  const { t, language } = useI18n();
  const [range, setRange] = useState<Range>(30);
  const [data, setData] = useState<{ dashboard: Dashboard; services: ServicesStatus } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/admin/dashboard?range=${range}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json) => {
        if (!live) return;
        setData(json);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [range]);

  const locale = localeOf(language);
  const num = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 0 });
  const money = (n: number) => `$${n.toFixed(n > 0 && n < 0.1 ? 3 : 2)}`;
  const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(Math.round(n)));
  const minutes = (m: number | null) => (m === null ? "–" : t("dash.minSec", { m: Math.floor(m), s: Math.round((m % 1) * 60) }));
  const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(locale, { day: "2-digit", month: "short", timeZone: "UTC" });
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="font-medium">{t("dash.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("dash.intro")}</p>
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

  const { dashboard: d, services } = data;
  const labels = d.buckets.map((b) => day(b.start));
  const bucketWord = d.bucket === "week" ? t("dash.perWeek") : t("dash.perDay");
  const runSeries: Series[] = [
    { key: "finished", label: t("dash.finished"), color: BLUE },
    { key: "stopped", label: t("dash.stopped"), color: LIGHT },
    { key: "refused", label: t("dash.refused"), color: GREY },
    { key: "limited", label: t("dash.limited"), color: AMBER },
    { key: "failed", label: t("dash.failedRuns"), color: RED },
  ];
  const timeSeries: Series[] = [
    { key: "p50", label: t("dash.p50"), color: BLUE },
    { key: "p95", label: t("dash.p95"), color: ORANGE, dashed: true },
  ];
  const tokenSeries: Series[] = [
    { key: "in", label: t("dash.tokensIn"), color: BLUE },
    { key: "out", label: t("dash.tokensOut"), color: GREEN },
  ];
  const creditSeries: Series[] = [
    { key: "firecrawl", label: "Firecrawl", color: ORANGE },
    { key: "tavily", label: "Tavily", color: GREEN },
  ];
  const active = d.buckets.filter((b) => b.finished + b.stopped + b.failed + b.refused + b.limited > 0);
  const providerLabel = (p: string) => {
    if (p === "model") return t("dash.kind.model");
    const key = `usage.provider.${p}` as MessageKey;
    const label = t(key);
    return label === key ? p : label; // a provider without a name in the word lists keeps its own
  };
  const toolLabel = (x: Dashboard["tools"][number]) => (x.kind === "model" ? providerLabel(x.provider) : `${providerLabel(x.provider)} · ${t(`dash.kind.${x.kind}` as MessageKey)}`);
  const total = d.inputCheck.passed + d.inputCheck.refused;

  return (
    <section className="space-y-4">
      {header}

      <div className="rounded-xl border bg-card p-4 shadow-sm">
        <h3 className="text-sm font-medium">{t("dash.output")}</h3>
        <p className="mt-1 text-sm">
          {t("dash.outputLine", { reports: num(d.output.savedReports), sources: num(d.output.sources), questions: num(d.output.questions) })} ·{" "}
          {t(d.output.activeAccounts === 1 ? "dash.accountsOne" : "dash.accountsMany", { n: num(d.output.activeAccounts) })}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">{t("dash.outputNote")}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label={t("dash.runs")} value={num(d.kpi.runs)} />
        <Tile label={t("dash.finishedPct")} value={d.kpi.finishedPct === null ? "–" : `${d.kpi.finishedPct}%`} />
        <Tile label={t("dash.typical")} value={minutes(d.kpi.medianMinutes)} />
        <Tile label={t("dash.tokens")} value={compact(d.kpi.tokens)} />
        <Tile label={t("dash.cost")} value={money(d.kpi.costUsd)} />
        <Tile label={t("dash.questions")} value={num(d.kpi.questions)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={t("dash.runsPer", { per: bucketWord })}
          series={runSeries}
          table={{ columns: [t("dash.day"), ...runSeries.map((s) => s.label)], rows: active.map((b) => [day(b.start), b.finished, b.stopped, b.refused, b.limited, b.failed]) }}
        >
          <StackedBars labels={labels} series={runSeries} values={d.buckets.map((b) => [b.finished, b.stopped, b.refused, b.limited, b.failed])} label={t("dash.runsPer", { per: bucketWord })} />
        </ChartCard>
        <ChartCard
          title={t("dash.runTime")}
          series={timeSeries}
          note={t("dash.runTimeNote")}
          table={{ columns: [t("dash.day"), t("dash.p50"), t("dash.p95")], rows: d.buckets.filter((b) => b.p50Minutes !== null).map((b) => [day(b.start), minutes(b.p50Minutes), minutes(b.p95Minutes)]) }}
        >
          <LineChart labels={labels} series={timeSeries} values={d.buckets.map((b) => [b.p50Minutes, b.p95Minutes])} unit="min" label={t("dash.runTime")} />
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          title={t("dash.toolCalls")}
          note={t("dash.toolCallsNote")}
          table={{ columns: [t("dash.tool"), t("dash.calls"), t("dash.failedCalls"), t("dash.fromCache")], rows: d.tools.map((x) => [toolLabel(x), x.calls, x.failed, x.cached]) }}
        >
          <HBars
            failedLabel={t("dash.failedCalls")}
            rows={d.tools.filter((x) => x.calls > 0).slice(0, 10).map((x) => ({ label: toolLabel(x), value: x.calls, failed: x.failed }))}
          />
        </ChartCard>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <h3 className="text-sm font-medium">{t("dash.inputCheck")}</h3>
          <p className="mt-3 text-2xl font-semibold tabular-nums">{t("admin.ofN", { a: num(d.inputCheck.passed), b: num(total) })}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("dash.inputCheckNote")}</p>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <h3 className="text-sm font-medium">{t("dash.errors")}</h3>
          {d.errors.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("dash.noErrors")}</p>
          ) : (
            <ul className="mt-2 max-h-64 overflow-auto text-sm">
              {d.errors.map((e, i) => (
                <li key={i} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 border-t py-1.5 first:border-t-0">
                  <span className="text-xs text-muted-foreground tabular-nums">{when(e.at)}</span>
                  <span className="break-words">
                    {e.runId ? (
                      <a href={`/runs/${encodeURIComponent(e.runId)}`} className="underline-offset-2 hover:underline">
                        {e.message}
                      </a>
                    ) : (
                      e.message
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={t("dash.tokensPer", { per: bucketWord })}
          series={tokenSeries}
          table={{ columns: [t("dash.day"), t("dash.tokensIn"), t("dash.tokensOut")], rows: d.buckets.filter((b) => b.inputTokens + b.outputTokens > 0).map((b) => [day(b.start), num(b.inputTokens), num(b.outputTokens)]) }}
        >
          <StackedBars labels={labels} series={tokenSeries} values={d.buckets.map((b) => [b.inputTokens, b.outputTokens])} format={compact} label={t("dash.tokensPer", { per: bucketWord })} />
        </ChartCard>
        <ChartCard
          title={t("dash.costPer", { per: bucketWord })}
          note={t("dash.costNote")}
          table={{ columns: [t("dash.day"), t("dash.cost")], rows: d.buckets.filter((b) => b.costUsd > 0).map((b) => [day(b.start), money(b.costUsd)]) }}
        >
          <StackedBars labels={labels} series={[{ key: "cost", label: t("dash.cost"), color: VIOLET }]} values={d.buckets.map((b) => [b.costUsd])} format={money} label={t("dash.costPer", { per: bucketWord })} />
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={t("dash.creditsPer", { per: bucketWord })}
          series={creditSeries}
          table={{ columns: [t("dash.day"), "Firecrawl", "Tavily"], rows: d.buckets.filter((b) => b.firecrawlCredits + b.tavilyCredits > 0).map((b) => [day(b.start), b.firecrawlCredits, b.tavilyCredits]) }}
        >
          <StackedBars labels={labels} series={creditSeries} values={d.buckets.map((b) => [b.firecrawlCredits, b.tavilyCredits])} label={t("dash.creditsPer", { per: bucketWord })} />
        </ChartCard>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <h3 className="text-sm font-medium">{t("dash.services")}</h3>
          <ul className="mt-2 space-y-1.5 text-sm">
            <ServiceRow ok={services.firecrawl.keySet ? services.firecrawl.creditsLeft !== null && services.firecrawl.creditsLeft >= THRESHOLDS.creditsLow : null}>
              {t("dash.svc.firecrawl", { state: creditText(services.firecrawl, t) })}
            </ServiceRow>
            <ServiceRow ok={services.tavily.keySet ? services.tavily.creditsLeft !== null && services.tavily.creditsLeft >= THRESHOLDS.creditsLow : null}>
              {t("dash.svc.tavily", { state: creditText(services.tavily, t) })}
            </ServiceRow>
            <ServiceRow ok={services.openrouter.keySet}>{t(services.openrouter.keySet ? "dash.svc.openrouter" : "dash.svc.openrouterOff", { model: services.openrouter.model })}</ServiceRow>
            <ServiceRow ok={services.sec.contactSet}>{t(services.sec.contactSet ? "dash.svc.sec" : "dash.svc.secOff")}</ServiceRow>
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            {t("dash.svc.limits", { searches: limits.searches, reads: limits.pageReads, minutes: limits.minutes, runs: limits.runsPerDay, cost: limits.costPerDay.toFixed(2) })}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{t("dash.svc.checked", { time: when(services.checkedAt) })}</p>
        </div>
      </div>
    </section>
  );
}

function creditText(s: ServicesStatus["firecrawl"], t: (k: MessageKey, v?: Record<string, string | number>) => string): string {
  if (!s.keySet) return t("dash.svc.noKey");
  if (s.creditsLeft === null) return t("dash.svc.unknown");
  return t("dash.svc.left", { n: s.creditsLeft });
}
