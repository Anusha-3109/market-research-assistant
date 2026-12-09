"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { ALERTS, THRESHOLDS, type AlertId } from "@/backend/admin/alerts";
import type { Monitoring } from "@/backend/admin/monitoring";
import type { AppEvent } from "@/backend/events";
import type { MessageKey } from "@/backend/i18n/translate";
import { localeOf } from "@/backend/i18n/languages";

type Filter = "all" | "warn" | "error";

/** The event each alert writes; "down" and "errors" are seen by Google Cloud itself. */
const ALERT_EVENT: Partial<Record<AlertId, string>> = { credits: "credits.low", spend: "spend.high", slow: "run.slow" };

function Mark({ state }: { state: "ok" | "warn" | "off" }) {
  const look = { ok: ["✓", "text-emerald-600 dark:text-emerald-400"], warn: ["!", "text-amber-600 dark:text-amber-400"], off: ["–", "text-muted-foreground"] }[state];
  return (
    <span aria-hidden="true" className={`w-3 font-semibold ${look[1]}`}>
      {look[0]}
    </span>
  );
}

function Row({ state, label, value }: { state: "ok" | "warn" | "off"; label: string; value: string }) {
  return (
    <li className="grid grid-cols-[0.9rem_minmax(0,1fr)_auto] items-center gap-2 border-t py-1.5 text-sm first:border-t-0">
      <Mark state={state} />
      <span>{label}</span>
      <span className="text-right text-xs text-muted-foreground">{value}</span>
    </li>
  );
}

const LEVEL_LOOK: Record<AppEvent["level"], string> = {
  info: "bg-muted text-muted-foreground",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  error: "bg-red-500/15 text-red-700 dark:text-red-300",
};

/** Settings, Admin, Monitoring (the owner only): health now, the latest events, the alerts and the last 24 hours. */
export function AdminMonitoring() {
  const { t, language } = useI18n();
  const [data, setData] = useState<Monitoring | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/admin/monitoring")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json: Monitoring) => {
        setData(json);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const locale = localeOf(language);
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC" });
  const uptime = (s: number) => {
    const d = Math.floor(s / 86_400);
    const h = Math.floor((s % 86_400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
  };

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="font-medium">{t("mon.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("mon.intro")}</p>
      </div>
      <button type="button" onClick={load} className="rounded-md border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground">
        {t("mon.refresh")}
      </button>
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

  const { health: h, events, last24 } = data;
  const credits = (name: "firecrawl" | "tavily", label: string) => {
    const s = h.services?.[name];
    if (!s?.keySet) return <Row state="off" label={label} value={t("dash.svc.noKey")} />;
    if (s.creditsLeft === null) return <Row state="warn" label={label} value={s.problem ?? t("dash.svc.unknown")} />;
    return <Row state={s.creditsLeft < THRESHOLDS.creditsLow ? "warn" : "ok"} label={label} value={t("dash.svc.left", { n: s.creditsLeft })} />;
  };
  const shown = events.filter((e) => filter === "all" || e.level === filter);
  const lastOf = (event: string) => events.find((e) => e.event === event);

  return (
    <section className="space-y-4">
      {header}

      <div className="surface-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-medium">{t("mon.health")}</h3>
          <span className="text-xs text-muted-foreground">
            {t("mon.healthMeta", { time: when(h.checkedAt), revision: h.revision ?? t("mon.local"), up: uptime(h.upSeconds) })}
          </span>
        </div>
        <ul className="mt-2">
          <Row state={h.database.ok ? "ok" : "warn"} label={t("mon.database")} value={h.database.ok ? t("mon.ms", { ms: h.database.ms }) : t("mon.down")} />
          <Row state={h.services?.openrouter.keySet ? "ok" : "warn"} label={t("mon.openrouter")} value={h.services?.openrouter.keySet ? t("mon.keySet") : t("dash.svc.noKey")} />
          <Row state={h.services?.anthropic?.keySet ? "ok" : "warn"} label={t("mon.anthropic")} value={h.services?.anthropic?.keySet ? t("mon.keySet") : t("dash.svc.noKey")} />
          {credits("firecrawl", "Firecrawl")}
          <Row state={h.services?.serper?.keySet ? "ok" : "off"} label="Serper" value={h.services?.serper?.keySet ? t("mon.keySet") : t("dash.svc.noKey")} />
          {credits("tavily", "Tavily")}
          <Row state={h.services?.sec.contactSet ? "ok" : "off"} label="SEC EDGAR" value={h.services?.sec.contactSet ? t("mon.contactSet") : t("mon.notSet")} />
          <Row state={h.stuckRuns ? "warn" : "ok"} label={t("mon.stuck", { min: THRESHOLDS.stuckRunMinutes })} value={h.stuckRuns ? String(h.stuckRuns) : t("mon.none")} />
          <Row state={h.slowRuns ? "warn" : "ok"} label={t("mon.slow", { min: THRESHOLDS.slowRunMinutes })} value={h.slowRuns ? String(h.slowRuns) : t("mon.none")} />
          <Row state={h.spendTodayUsd > THRESHOLDS.spendPerDayUsd ? "warn" : "ok"} label={t("mon.spend")} value={`$${h.spendTodayUsd.toFixed(2)}`} />
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">{t("mon.healthNote")}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 surface-card p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">{t("mon.log")}</h3>
            <div className="flex gap-1" role="group" aria-label={t("mon.filter")}>
              {(["all", "warn", "error"] as Filter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={`rounded-md border px-2 py-0.5 text-xs ${filter === f ? "pill-on" : "pill-off"}`}
                >
                  {t(`mon.filter.${f}` as MessageKey)}
                </button>
              ))}
            </div>
          </div>
          {shown.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t("mon.noEvents")}</p>
          ) : (
            <ul className="max-h-96 overflow-auto">
              {shown.map((e) => (
                <li key={e.id} className="border-t first:border-t-0">
                  <button
                    type="button"
                    aria-expanded={open === e.id}
                    onClick={() => setOpen(open === e.id ? null : e.id)}
                    className="grid w-full grid-cols-[7.5rem_3.5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-0.5 py-1.5 text-left text-sm"
                  >
                    <span className="font-mono text-xs text-muted-foreground">{when(e.createdAt)}</span>
                    <span className={`rounded px-1.5 text-center text-[11px] font-medium ${LEVEL_LOOK[e.level]}`}>{t(`mon.level.${e.level}` as MessageKey)}</span>
                    <span className="col-span-3 break-words sm:col-span-1">{e.message}</span>
                  </button>
                  {open === e.id && (
                    <pre className="mb-2 overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-muted p-2 font-mono text-xs">
                      {JSON.stringify({ event: e.event, time: e.createdAt, account: e.account, ...(e.detail ?? {}) }, null, 1)}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted-foreground">{t("mon.logNote")}</p>
        </div>

        <div className="surface-card p-4">
          <h3 className="text-sm font-medium">{t("mon.alerts")}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{t("mon.alertsNote")}</p>
          <ul className="mt-2">
            {ALERTS.map((id) => {
              const event = ALERT_EVENT[id];
              const last = event ? lastOf(event) : undefined;
              return (
                <li key={id} className="grid grid-cols-[0.9rem_minmax(0,1fr)_auto] items-start gap-2 border-t py-1.5 text-sm first:border-t-0">
                  <Mark state={last ? "warn" : "ok"} />
                  <span>
                    <span className="font-medium">{t(`mon.alert.${id}` as MessageKey)}</span>
                    <br />
                    <span className="text-xs text-muted-foreground">{t(`mon.alert.${id}.rule` as MessageKey, { ...THRESHOLDS })}</span>
                  </span>
                  <span className="text-right text-xs text-muted-foreground">{last ? t("mon.lastWarned", { time: when(last.createdAt) }) : event ? t("mon.quiet") : t("mon.byGoogle")}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="surface-card p-4">
        <h3 className="text-sm font-medium">{t("mon.last24")}</h3>
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {(
            [
              ["mon.n.errors", last24.errors],
              ["mon.n.warnings", last24.warnings],
              ["mon.n.refused", last24.refused],
              ["mon.n.limits", last24.limits],
              ["mon.n.failedCalls", `${last24.failedCalls} / ${last24.calls}`],
            ] as [MessageKey, number | string][]
          ).map(([key, value]) => (
            <div key={key} className="stat-tile px-3 py-2">
              <p className="text-xs text-muted-foreground">{t(key)}</p>
              <p className="text-2xl font-semibold tabular-nums">{value}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{t("mon.last24Note")}</p>
      </div>
    </section>
  );
}
