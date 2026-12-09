"use client";

import { Check, Loader2, RotateCw, Square } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AskChatLauncher } from "@/frontend/components/markavi/ask-chat-launcher";
import { CompareMenu } from "@/frontend/components/markavi/compare-menu";
import { ShareMenu } from "@/frontend/components/markavi/share-menu";
import { useFindOnPage } from "@/frontend/components/markavi/search-dialog";
import { NotesProvider } from "@/frontend/components/markavi/fact-note";
import { DownloadMenu } from "@/frontend/components/markavi/download-menu";
import { useI18n } from "@/frontend/components/i18n-provider";
import { localeOf } from "@/backend/i18n/languages";
import { ReportChanges } from "@/frontend/components/markavi/report-changes";
import { ReportRating } from "@/frontend/components/markavi/report-rating";
import { AgeNotice } from "@/frontend/components/markavi/source-age";
import { ReportView, SourcesList } from "@/frontend/components/markavi/report-view";
import { DeepDiveReviewCard, MarketReviewCard, SaveCard } from "@/frontend/components/markavi/review-cards";
import { StatusBadge } from "@/frontend/components/markavi/status-badge";
import { UsagePanel } from "@/frontend/components/markavi/usage-panel";
import { RunFlowSection, RunFlowView } from "@/frontend/components/markavi/run-flow";
import { Button } from "@/frontend/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import type { SaveRequest } from "@/backend/agent/common";
import { isTested, supportsTemperature } from "@/backend/agent/generation";
import { modelLabel } from "@/backend/agent/models";
import type { MessageKey } from "@/backend/i18n/translate";
import { en } from "@/backend/i18n/en";
import type { DeepDiveReviewRequest } from "@/backend/agent/deep-dive";
import type { MarketReviewRequest } from "@/backend/agent/market";
import { api, ApiError, type RunState, type StartRequest } from "@/frontend/lib/client/api";
import { browserLanguage, translateServerMessage } from "@/backend/i18n/server-messages";

const POLL_MS = 1500;

/** One run: progress while it works, the review and save cards when it pauses, then the report. */
export function RunView({ runId }: { runId: string }) {
  const { t, language } = useI18n();
  const rawWarning = useSearchParams().get("warning");
  const warning = rawWarning && translateServerMessage(rawWarning, browserLanguage());
  const [state, setState] = useState<RunState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const router = useRouter();
  useFindOnPage(Boolean(state?.saved && state.report));

  const load = useCallback(async () => {
    try {
      setState(await api.run(runId));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("run.notLoaded"));
    }
  }, [runId, t]);

  // Poll while the run works; stop when it waits for you or has ended.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const tick = async () => {
      await load();
      if (alive) timer = setTimeout(tick, POLL_MS);
    };
    if (!state || state.status === "running" || busy) tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.status, busy, load]);

  async function decide(decision: unknown) {
    setBusy(true);
    try {
      await api.resume(runId, decision);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("run.notSent"));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    try {
      await api.stop(runId);
      await load();
    } finally {
      setBusy(false);
    }
  }

  /** The same research again, with the same inputs; the new report shows what changed. */
  async function runAgain() {
    if (!state?.report) return;
    setStarting(true);
    try {
      const { runId: next, warnings } = await api.start({ mode: state.report.mode, input: state.report.input } as StartRequest);
      router.push(`/runs/${next}${warnings.length ? `?warning=${encodeURIComponent(warnings[0])}` : ""}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("run.notSent"));
      setStarting(false);
    }
  }

  if (error && !state) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!state) return <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;

  const pending = state.pending;
  const working = state.status === "running";
  const title = state.report?.title ?? (state.mode === "market" ? t("start.market") : t("start.deepDive"));
  // The Usage panel loads again when a step ends or the status changes.
  const usageKey = `${state.usage.steps}|${state.status}`;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <StatusBadge status={state.status} saved={state.saved} />
            <span>
              {t("run.usage", {
                cost: `$${state.usage.costUsd.toFixed(3)}${state.usage.costIncomplete ? ` ${t("run.atLeast")}` : ""}`,
                credits: state.usage.credits,
                seconds: Math.round(state.usage.latencyMs / 1000),
                model: modelLabel(state.model),
              })}
            </span>
            {state.generation && !isTested(state.generation) && (
              <span>
                {t("run.generation", {
                  temperature: supportsTemperature(state.model) ? state.generation.temperature.toFixed(1) : t("gen.notUsed"),
                  max: state.generation.maxTokens === null ? t("gen.noLimit") : state.generation.maxTokens.toLocaleString(localeOf(language)),
                })}
              </span>
            )}
            {state.disabledTools?.length > 0 && (
              <span>{t("run.toolsOff", { tools: state.disabledTools.map((tool) => t(`tools.name.${tool}` as MessageKey)).join(", ") })}</span>
            )}
          </p>
        </div>
        {working && (
          <Button variant="outline" size="sm" onClick={stop} disabled={busy}>
            <Square className="size-3.5" aria-hidden="true" /> {t("run.stop")}
          </Button>
        )}
        {state.saved && state.report && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={runAgain} disabled={starting} title={t("run.againHint")}>
              {starting ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <RotateCw className="size-3.5" aria-hidden="true" />}
              {t("run.again")}
            </Button>
            <CompareMenu runId={runId} mode={state.report.mode} />
            <ShareMenu runId={runId} />
            <DownloadMenu runId={runId} />
          </div>
        )}
      </header>

      {warning && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">{warning}</p>}
      {state.error && <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">{state.error}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {state.flow && !state.report && <RunFlowSection flow={state.flow} />}
      {!state.flow && (working || state.progress.lines.length > 0) && !state.report && (
        <ul aria-live="polite" className="space-y-1 text-sm text-muted-foreground">
          {state.progress.lines.map((l) => (
            <li key={l.label} className="flex items-center gap-2">
              <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
              {`progress.${l.step}` in en ? t(`progress.${l.step}` as MessageKey) : l.label}
              {l.count > 1 ? ` (${l.count})` : ""}
            </li>
          ))}
          {working && (
            <li className="flex items-center gap-2">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {t("run.working")}
            </li>
          )}
        </ul>
      )}

      {pending?.kind === "review" && (pending as MarketReviewRequest).mode === "market" && <MarketReviewCard request={pending as MarketReviewRequest} decide={decide} busy={busy} />}
      {pending?.kind === "review" && (pending as DeepDiveReviewRequest).mode === "deep_dive" && <DeepDiveReviewCard request={pending as DeepDiveReviewRequest} decide={decide} busy={busy} />}
      {pending?.kind === "save" && <SaveCard request={pending as SaveRequest} decide={decide} busy={busy} report={state.report} />}

      {state.report && (
        <Tabs defaultValue="report">
          <TabsList>
            <TabsTrigger value="report">{t("run.tabReport")}</TabsTrigger>
            <TabsTrigger value="sources">{t("run.tabSources", { n: state.report.sources.length })}</TabsTrigger>
            <TabsTrigger value="usage">{t("run.tabUsage")}</TabsTrigger>
          </TabsList>
          <TabsContent value="report" className="surface-card px-5 py-2">
            {state.saved && <ReportChanges report={state.report} />}
            <AgeNotice report={state.report} className="mt-3" />
            {state.saved ? (
              <NotesProvider runId={runId}>
                <ReportView report={state.report} />
              </NotesProvider>
            ) : (
              <ReportView report={state.report} />
            )}
            {state.saved && <ReportRating runId={runId} />}
          </TabsContent>
          <TabsContent value="sources" className="surface-card p-5">
            <SourcesList report={state.report} />
          </TabsContent>
          <TabsContent value="usage" className="surface-card p-5">
            <h2 className="sr-only">{t("usage.title")}</h2>
            {state.flow && (
              <section aria-labelledby="usage-flow" className="mb-6 space-y-3">
                <h3 id="usage-flow" className="text-sm font-medium">
                  {t("flow.title")}
                </h3>
                <RunFlowView flow={state.flow} />
              </section>
            )}
            <UsagePanel runId={runId} refreshKey={usageKey} />
          </TabsContent>
        </Tabs>
      )}
      {state.report && <AskChatLauncher runId={runId} />}

      {!state.report && state.usage.steps > 0 && (
        <details className="group surface-card" open={working}>
          <summary className="cursor-pointer select-none px-5 py-3 text-sm font-medium">{t("usage.title")}</summary>
          <div className="border-t p-5">
            <UsagePanel runId={runId} refreshKey={usageKey} />
          </div>
        </details>
      )}

      {!working && !pending && !state.report && state.status !== "failed" && <p className="text-sm text-muted-foreground">{t("run.noReport")}</p>}
      {!working && !pending && !state.report && (state.status === "failed" || state.status === "stopped") && (
        <Link href="/" className="inline-flex text-sm font-medium underline underline-offset-4">
          {t("run.newResearch")}
        </Link>
      )}
    </div>
  );
}
