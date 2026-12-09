"use client";

import { useEffect, useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { YOUR_STAGES, type FlowStage, type RunFlow } from "@/backend/agent/flow";
import type { MessageKey } from "@/backend/i18n/translate";
import { cn } from "@/frontend/lib/utils";

/** 6 s, 2 m 14 s, 1 h 5 m. */
export function shortDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

const DOT: Record<FlowStage["state"], string> = {
  done: "bg-emerald-500",
  now: "bg-violet-500 animate-pulse",
  waiting: "bg-amber-500 animate-pulse",
  stopped: "bg-muted-foreground",
  failed: "bg-destructive",
  next: "bg-muted-foreground/40",
};

const CARD: Record<FlowStage["state"], string> = {
  done: "border-border bg-card",
  now: "border-violet-400 bg-violet-50 dark:border-violet-700 dark:bg-violet-950/40",
  waiting: "border-amber-400 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40",
  stopped: "border-border bg-card",
  failed: "border-destructive/60 bg-card",
  next: "border-dashed border-border bg-transparent opacity-60",
};

/** The dotted line between two steps. */
function Connector() {
  return (
    <span aria-hidden="true" className="mt-[1.3rem] flex w-6 shrink-0 items-center">
      <span className="size-1 rounded-full bg-muted-foreground/50" />
      <span className="h-0 flex-1 border-t border-dotted border-muted-foreground/50" />
      <span className="size-1 rounded-full bg-muted-foreground/50" />
    </span>
  );
}

/**
 * A run's steps as a flow: each step with the tool calls made while it ran
 * hanging under it, its time and its model cost. The step working now pulses;
 * steps still to come are faded.
 */
export function RunFlowView({ flow }: { flow: RunFlow }) {
  const t = useT();
  const open = flow.stages.some((s) => s.openSince);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open]);

  const coming = flow.stages.filter((s) => s.state === "next");
  const shown = [...flow.stages.filter((s) => s.state !== "next"), ...coming.slice(0, 1)];
  const more = coming.slice(1);
  const done = flow.stages.filter((s) => s.state === "done").length;

  const name = (stage: string) => t(`flow.stage.${stage}` as MessageKey);
  const timeOf = (s: FlowStage) => s.durationMs + (s.openSince ? Math.max(0, now - Date.parse(s.openSince)) : 0);

  function subline(s: FlowStage): string | null {
    if (s.state === "next") return null;
    if (YOUR_STAGES.has(s.stage)) return s.state === "waiting" ? t("flow.waiting") : t("flow.yours");
    const cost = s.tools.some((x) => x.tool === "model") ? `${s.costIncomplete ? "≥ " : ""}$${s.costUsd.toFixed(3)}` : null;
    const state = s.state === "now" ? t("flow.now") : s.state === "stopped" ? t("flow.stopped") : s.state === "failed" ? t("flow.failedHere") : null;
    return [shortDuration(timeOf(s)), cost, state].filter(Boolean).join(" · ");
  }

  return (
    <ol aria-label={t("flow.label", { done, total: flow.stages.length })} className="flex flex-wrap items-start gap-y-4">
      {shown.map((s, i) => (
        <li key={s.stage} className="flex items-start" aria-current={s.state === "now" || s.state === "waiting" ? "step" : undefined}>
          {i > 0 && <Connector />}
          <div>
            <div className={cn("min-w-36 rounded-lg border px-3 py-2", CARD[s.state])}>
              <p className="flex items-center gap-2 text-sm font-medium">
                <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", DOT[s.state])} />
                {name(s.stage)}
                {s.runs > 1 && <span className="text-xs font-normal text-muted-foreground">{t("flow.runs", { n: s.runs })}</span>}
              </p>
              {subline(s) && <p className="mt-0.5 pl-4 text-xs tabular-nums text-muted-foreground">{subline(s)}</p>}
            </div>
            {(s.tools.length > 0 || s.failed > 0) && (
              <ul className="ml-3 mt-1 space-y-1 border-l border-dotted border-muted-foreground/50 pl-3 pt-1">
                {s.tools.map((tool) => (
                  <li
                    key={tool.tool}
                    className={cn(
                      "w-fit rounded-full border px-2 py-0.5 text-xs tabular-nums",
                      s.state === "now" && tool.tool === "model" ? "border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200" : "bg-card text-muted-foreground",
                    )}
                  >
                    {t(`flow.tool.${tool.tool}` as MessageKey, { n: tool.calls })}
                  </li>
                ))}
                {s.failed > 0 && (
                  <li className="w-fit rounded-full border border-destructive/40 bg-destructive/5 px-2 py-0.5 text-xs text-destructive">{t("flow.failed", { n: s.failed })}</li>
                )}
              </ul>
            )}
          </div>
        </li>
      ))}
      {more.length > 0 && (
        <li className="flex items-start" title={more.map((s) => name(s.stage)).join(" → ")}>
          <Connector />
          <div className={cn("rounded-lg border px-3 py-2 text-sm", CARD.next)}>{t("flow.moreSteps", { n: more.length })}</div>
        </li>
      )}
    </ol>
  );
}

/** The flow with its title and a note on what it counts. */
export function RunFlowSection({ flow }: { flow: RunFlow }) {
  const t = useT();
  return (
    <section aria-labelledby="run-flow-title" className="surface-card space-y-3 p-5">
      <h2 id="run-flow-title" className="text-sm font-medium">
        {t("flow.title")}
      </h2>
      <RunFlowView flow={flow} />
      <p className="text-xs text-muted-foreground">{t("flow.note")}</p>
    </section>
  );
}
