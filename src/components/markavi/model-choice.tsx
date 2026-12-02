"use client";

import { ChevronDown } from "lucide-react";
import { AGENT_MODELS, DEFAULT_AGENT_MODEL, type AgentModelId } from "@/lib/agent/models";
import type { ModelStat } from "@/lib/eval/results-page";
import { cn } from "@/lib/utils";

/**
 * The model choice on the start screen, folded away: most people keep the
 * recommended model. Each model shows its results from the evaluation (the
 * saved rounds), or that it has not been evaluated.
 */
export function ModelChoice({ value, onChange, stats }: { value: AgentModelId; onChange: (id: AgentModelId) => void; stats: Record<string, ModelStat> }) {
  const chosen = AGENT_MODELS.find((m) => m.id === value)!;
  return (
    <details className="mt-4 rounded-lg border px-3 py-2 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
        <span>
          Model: <span className="font-medium">{chosen.label}</span>
          {value === DEFAULT_AGENT_MODEL && <span className="text-muted-foreground"> (recommended)</span>}
        </span>
        <span className="ml-auto text-xs text-muted-foreground">optional</span>
      </summary>
      <fieldset className="mt-3 grid gap-1.5">
        <legend className="sr-only">Language model for this research</legend>
        {AGENT_MODELS.map((m) => {
          const s = stats[m.id];
          return (
            <label
              key={m.id}
              className={cn("flex cursor-pointer items-start gap-2.5 rounded-md border px-2.5 py-2", m.id === value ? "border-primary/60 bg-muted/50" : "hover:bg-muted/40")}
            >
              <input type="radio" name="model" value={m.id} checked={m.id === value} onChange={() => onChange(m.id)} className="mt-1" />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{m.label}</span> <span className="text-xs text-muted-foreground">{m.company}</span>
                {m.id === DEFAULT_AGENT_MODEL && <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px]">recommended</span>}
                <span className={cn("block text-xs", s ? "text-muted-foreground" : "text-amber-700 dark:text-amber-400")}>
                  {s ? `Companies found ${s.companies ?? "–"}% · Ask right ${s.ask ?? "–"}%` : "Not evaluated yet"}
                </span>
              </span>
              <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">{s ? `$${s.costUsd.toFixed(3)} / run` : "–"}</span>
            </label>
          );
        })}
      </fieldset>
      <p className="mt-2 text-xs text-muted-foreground">
        Results from the evaluation (five checked cases, average per run). The checks on sources, quotes and names are the same for every model, and your daily cost limit applies.
      </p>
    </details>
  );
}
