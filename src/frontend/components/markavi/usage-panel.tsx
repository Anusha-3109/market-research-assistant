"use client";

import { useEffect, useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { localeOf } from "@/backend/i18n/languages";
import { browserLanguage } from "@/backend/i18n/server-messages";
import { Button } from "@/frontend/components/ui/button";
import { modelLabel } from "@/backend/agent/models";
import { api } from "@/frontend/lib/client/api";
import { en } from "@/backend/i18n/en";
import type { MessageKey } from "@/backend/i18n/translate";
import type { CallView, ProviderUsage, UsageBreakdown } from "@/backend/usage/breakdown";
import type { UsageKind } from "@/backend/usage/types";
import { SpotlightGrid } from "@/frontend/components/markavi/spotlight-grid";

/** How many calls the list shows before "Show all". */
const FIRST_CALLS = 8;

const KIND_BAR: Record<UsageKind, string> = { search: "bg-sky-500", page_read: "bg-amber-500", model: "bg-violet-500" };
/** A page that does not exist: an answer, not a failure. */
const MISSING_BAR = "bg-zinc-400 dark:bg-zinc-500";
const KIND_TEXT: Record<UsageKind, string> = {
  search: "text-sky-700 dark:text-sky-300",
  page_read: "text-amber-700 dark:text-amber-300",
  model: "text-violet-700 dark:text-violet-300",
};

const usd = (n: number) => `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(3)}`;
/** A count in the page's language: 1,234 in English, 1.234 in German. */
const count = (n: number) => n.toLocaleString(localeOf(browserLanguage()));
const compact = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
/** "1 call", "5 calls"; "1 credit", "8 credits". */
const callsText = (t: ReturnType<typeof useT>, n: number) => (n === 1 ? t("usage.callOne") : t("usage.callsN", { n: count(n) }));
const creditsText = (t: ReturnType<typeof useT>, n: number) => (n === 1 ? t("usage.creditOne") : t("usage.creditsN", { n: count(n) }));
const seconds = (ms: number) => (ms < 10_000 ? (ms / 1000).toFixed(1) : String(Math.round(ms / 1000)));

/**
 * The run's usage and tool calls: totals, cost by step, calls by provider,
 * a timeline and every call with what it returned. Loaded again whenever
 * `refreshKey` changes (the run page passes its step count and status).
 */
export function UsagePanel({ runId, refreshKey }: { runId: string; refreshKey: string }) {
  const t = useT();
  const [data, setData] = useState<UsageBreakdown | null>(null);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let alive = true;
    api.usage(runId).then(
      (d) => {
        if (!alive) return;
        setData(d);
        setFailed(false);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [runId, refreshKey]);

  if (failed && !data) return <p className="text-sm text-destructive">{t("usage.loadError")}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;
  if (data.calls.length === 0) return <p className="text-sm text-muted-foreground">{t("usage.empty")}</p>;

  const stepLabel = (step: string) => (`progress.${step}` in en ? t(`progress.${step}` as MessageKey) : step.replace(/_/g, " "));
  const providerLabel = (p: { provider: string; kind: UsageKind; model: string | null }) =>
    p.kind === "model" ? (p.model ? modelLabel(p.model) : t("usage.provider.model")) : `usage.provider.${p.provider}` in en ? t(`usage.provider.${p.provider}` as MessageKey) : p.provider;
  const kindLabel = (kind: UsageKind) => t(`usage.kind.${kind}` as MessageKey);
  const { totals, counts, byStep, byProvider, timeline, calls } = data;
  const maxStepCost = Math.max(...byStep.map((s) => s.costUsd), 0);
  const maxCalls = Math.max(...byProvider.map((p) => p.ok + p.failed + p.missing), 1);
  const shown = showAll ? calls : calls.slice(0, FIRST_CALLS);
  const hasAsk = calls.some((c) => c.step === "ask_report");

  return (
    <SpotlightGrid cards=".stat-tile" className="space-y-6">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label={t("usage.cost")} value={`${usd(totals.costUsd)}${totals.costIncomplete ? ` ${t("run.atLeast")}` : ""}`} />
        <Tile label={t("usage.tokens")} value={`${compact(totals.inputTokens)} / ${compact(totals.outputTokens)}`} />
        <Tile label={t("usage.credits")} value={count(totals.credits)} />
        <Tile
          label={t("usage.calls")}
          value={count(totals.steps)}
          note={counts.failed > 0 ? t("usage.failedCount", { n: counts.failed }) : undefined}
          extra={counts.missing > 0 ? t("usage.missingCount", { n: counts.missing }) : undefined}
        />
      </dl>
      {hasAsk && <p className="-mt-4 text-xs text-muted-foreground">{t("usage.askIncluded")}</p>}

      <section aria-labelledby="usage-steps">
        <h3 id="usage-steps" className="text-sm font-medium">
          {t("usage.byStep")}
        </h3>
        <p className="mb-2 text-xs text-muted-foreground">{t("usage.byStepNote")}</p>
        <ul className="space-y-1.5 text-xs">
          {byStep.map((s) => (
            <li key={s.step} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-2 sm:grid-cols-[minmax(0,14rem)_1fr_auto]">
              <span className="truncate" title={stepLabel(s.step)}>
                {stepLabel(s.step)}
              </span>
              <span className="h-2.5 rounded-sm bg-muted" aria-hidden="true">
                {maxStepCost > 0 && s.costUsd > 0 && <span className="block h-full rounded-sm bg-violet-500" style={{ width: `${Math.max(2, (s.costUsd / maxStepCost) * 100)}%` }} />}
              </span>
              <span className="text-right tabular-nums text-muted-foreground">
                {s.costUsd > 0 ? usd(s.costUsd) : s.credits > 0 ? creditsText(t, s.credits) : t("usage.free")} · {callsText(t, s.calls)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="usage-providers">
        <h3 id="usage-providers" className="text-sm font-medium">
          {t("usage.byProvider")}
        </h3>
        <p className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
          <Legend className="bg-emerald-500" label={t("usage.ok")} />
          <Legend className="bg-red-500" label={t("usage.failed")} />
          <Legend className={MISSING_BAR} label={t("usage.missing")} />
        </p>
        <p className="-mt-1 mb-2 text-xs text-muted-foreground">{t("usage.missingNote")}</p>
        <ul className="space-y-1.5 text-xs">
          {byProvider.map((p) => (
            <li key={`${p.provider}|${p.model ?? ""}`} className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-2 sm:grid-cols-[minmax(0,10rem)_1fr_auto]">
              <span className="truncate">{providerLabel(p)}</span>
              <span className="flex h-2.5" role="img" aria-label={t("usage.okFailedMissing", { ok: p.ok, failed: p.failed, missing: p.missing })}>
                <span className="block h-full rounded-l-sm bg-emerald-500" style={{ width: `${(p.ok / maxCalls) * 100}%` }} />
                <span className="block h-full bg-red-500" style={{ width: `${(p.failed / maxCalls) * 100}%` }} />
                <span className={`block h-full rounded-r-sm ${MISSING_BAR}`} style={{ width: `${(p.missing / maxCalls) * 100}%` }} />
              </span>
              <span className="text-right tabular-nums text-muted-foreground">{providerNote(p, t)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="usage-timeline">
        <h3 id="usage-timeline" className="text-sm font-medium">
          {t("usage.timeline")}
        </h3>
        <p className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
          {(["search", "page_read", "model"] as const).map((k) => (
            <Legend key={k} className={KIND_BAR[k]} label={kindLabel(k)} />
          ))}
          <Legend className="bg-red-500" label={t("usage.failed")} />
          <Legend className={MISSING_BAR} label={t("usage.missing")} />
        </p>
        <div className="relative h-9 rounded-md bg-muted" role="img" aria-label={t("usage.timelineLabel", { n: timeline.items.length, seconds: seconds(timeline.activeMs) })}>
          {timeline.items.map((item) => (
            <span
              key={item.id}
              className={`absolute h-2.5 rounded-[2px] ${item.status === "error" ? "top-5 bg-red-500" : item.status === "missing" ? `top-5 ${MISSING_BAR}` : `top-1.5 ${KIND_BAR[item.kind]}`}`}
              style={{ left: `${item.x * 100}%`, width: `${Math.min(item.w, 1 - item.x) * 100}%`, minWidth: 2 }}
            />
          ))}
          {timeline.pauses.map((p, i) => (
            <span key={i} className="absolute inset-y-0 border-l border-dashed border-foreground/40" style={{ left: `${p * 100}%` }} title={t("usage.paused")} />
          ))}
        </div>
        <p className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>0 s</span>
          {timeline.pauses.length > 0 && <span>{t("usage.pausesNote")}</span>}
          <span>{t("usage.activeSeconds", { seconds: seconds(timeline.activeMs) })}</span>
        </p>
      </section>

      <section aria-labelledby="usage-calls">
        <h3 id="usage-calls" className="mb-2 text-sm font-medium">
          {t("usage.allCalls", { n: calls.length })}
        </h3>
        <ol className="divide-y border-y text-xs">
          {shown.map((c) => (
            <CallRow key={c.id} call={c} stepLabel={stepLabel} providerLabel={providerLabel} kindLabel={kindLabel} />
          ))}
        </ol>
        {calls.length > FIRST_CALLS && (
          <Button variant="ghost" size="sm" className="mt-1" onClick={() => setShowAll(!showAll)}>
            {showAll ? t("usage.showFewer") : t("usage.showAll", { n: calls.length })}
          </Button>
        )}
      </section>
    </SpotlightGrid>
  );
}

function providerNote(p: ProviderUsage, t: ReturnType<typeof useT>): string {
  const parts = [callsText(t, p.ok + p.failed + p.missing)];
  if (p.kind === "model") parts.push(usd(p.costUsd));
  else if (p.credits > 0) parts.push(creditsText(t, p.credits));
  if (p.cached > 0) parts.push(t("usage.cachedN", { n: p.cached }));
  return parts.join(" · ");
}

function CallRow({
  call: c,
  stepLabel,
  providerLabel,
  kindLabel,
}: {
  call: CallView;
  stepLabel: (step: string) => string;
  providerLabel: (p: { provider: string; kind: UsageKind; model: string | null }) => string;
  kindLabel: (kind: UsageKind) => string;
}) {
  const t = useT();
  const d = c.detail;
  const result = d?.count != null ? t(`usage.result.${d.unit ?? "items"}` as MessageKey, { n: count(d.count) }) : null;
  let what: string;
  if (c.kind === "model") {
    what = `${stepLabel(c.step)} · ${t("usage.tokensInOut", { in: count(c.inputTokens ?? 0), out: count(c.outputTokens ?? 0) })}`;
  } else {
    const target = d?.target ? (c.kind === "search" ? `“${d.target}”` : d.target) : stepLabel(c.step);
    what =
      c.status === "error" ? `${target} → ${t("usage.failedCall")}` : c.status === "missing" ? `${target} → ${t("usage.missingCall")}` : result ? `${target} → ${result}` : target;
  }
  return (
    <li className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] gap-2 py-1.5 sm:grid-cols-[5.5rem_minmax(0,1fr)_8rem_4.5rem]">
      <span className={c.status === "error" ? "text-red-600 dark:text-red-400" : c.status === "missing" ? "text-muted-foreground" : KIND_TEXT[c.kind]}>{kindLabel(c.kind)}</span>
      <span className="min-w-0">
        <span className="block truncate" title={what}>
          {what}
        </span>
        {c.status !== "ok" && c.error && <span className="block truncate text-muted-foreground" title={c.error}>{c.error}</span>}
        <span className="block truncate text-muted-foreground sm:hidden">{providerLabel(c)}{c.fromCache ? ` · ${t("usage.fromCache")}` : ""}</span>
      </span>
      <span className="hidden truncate text-muted-foreground sm:block">
        {providerLabel(c)}
        {c.fromCache ? ` · ${t("usage.fromCache")}` : ""}
      </span>
      <span className="text-right tabular-nums text-muted-foreground">{c.kind === "model" && c.costUsd != null ? usd(c.costUsd) : `${seconds(c.latencyMs)} s`}</span>
    </li>
  );
}

function Tile({ label, value, note, extra }: { label: string; value: string; note?: string; extra?: string }) {
  return (
    <div className="stat-tile px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">
        {value}
        {note && <span className="ml-1.5 text-xs font-normal text-red-600 dark:text-red-400">{note}</span>}
        {extra && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{extra}</span>}
      </dd>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`size-2.5 rounded-[2px] ${className}`} aria-hidden="true" />
      {label}
    </span>
  );
}
