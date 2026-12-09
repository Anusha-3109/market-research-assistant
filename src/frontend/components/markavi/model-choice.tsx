"use client";

import { useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { Button } from "@/frontend/components/ui/button";
import { AGENT_MODELS, DEFAULT_AGENT_MODEL } from "@/backend/agent/models";
import { api, ApiError } from "@/frontend/lib/client/api";
import type { ModelStat } from "@/backend/eval/results-page";
import { cn } from "@/frontend/lib/utils";

/**
 * Settings, General: the model for new research runs, saved with the account.
 * Each model shows its results from the evaluation (the saved rounds).
 */
export function ModelChoice({ initial, stats }: { initial: string; stats: Record<string, ModelStat> }) {
  const t = useT();
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setState("saving");
    setError(null);
    try {
      const result = await api.saveSettings({ model: value });
      setSaved(result.model);
      setState("saved");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
      setState("idle");
    }
  }

  return (
    <section className="surface-card p-5">
      <h2 className="font-medium">{t("settings.model")}</h2>
      <p className="mt-1 mb-3 text-sm text-muted-foreground">{t("settings.modelIntro")}</p>
      <fieldset className="grid gap-1.5">
        <legend className="sr-only">{t("settings.model")}</legend>
        {AGENT_MODELS.map((m) => {
          const s = stats[m.id];
          return (
            <label
              key={m.id}
              className={cn("flex cursor-pointer items-start gap-2.5 rounded-md border px-2.5 py-2 text-sm", m.id === value ? "border-primary/60 bg-muted/50" : "hover:bg-muted/40")}
            >
              <input
                type="radio"
                name="model"
                value={m.id}
                checked={m.id === value}
                onChange={() => {
                  setValue(m.id);
                  setState("idle");
                }}
                className="mt-1"
              />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{m.label}</span> <span className="text-xs text-muted-foreground">{m.company}</span>
                {m.id === DEFAULT_AGENT_MODEL && <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px]">{t("settings.recommended")}</span>}
                <span className={cn("block text-xs", s ? "text-muted-foreground" : "text-amber-700 dark:text-amber-400")}>
                  {s ? t("settings.modelStats", { companies: s.companies ?? "–", ask: s.ask ?? "–" }) : t("settings.notEvaluated")}
                </span>
              </span>
              <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">{s ? `$${s.costUsd.toFixed(3)} ${t("common.perRun")}` : "–"}</span>
            </label>
          );
        })}
      </fieldset>
      <p className="mt-2 text-xs text-muted-foreground">{t("settings.modelNote")}</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="mt-3 flex items-center gap-3">
        <Button onClick={save} disabled={state === "saving" || value === saved}>
          {state === "saving" ? t("common.oneMoment") : t("common.save")}
        </Button>
        {state === "saved" && (
          <span role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
            {t("common.saved")}
          </span>
        )}
      </div>
    </section>
  );
}
