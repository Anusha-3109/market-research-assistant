"use client";

import { useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import { localeOf } from "@/lib/i18n/languages";
import { Button } from "@/components/ui/button";
import { isTested, MAX_TOKEN_CHOICES, supportsTemperature, TESTED_GENERATION, type Generation } from "@/lib/agent/generation";
import { modelLabel } from "@/lib/agent/models";
import { api, ApiError } from "@/lib/client/api";
import { cn } from "@/lib/utils";

/** Settings, Admin (the owner only): temperature and token limit for the owner's new runs and their Ask answers. */
export function GenerationSettings({ initial, model }: { initial: Generation; model: string }) {
  const { t, language } = useI18n();
  const [value, setValue] = useState<Generation>(initial);
  const [saved, setSaved] = useState<Generation>(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const changed = value.temperature !== saved.temperature || value.maxTokens !== saved.maxTokens;
  const change = (g: Partial<Generation>) => {
    setValue((v) => ({ ...v, ...g }));
    setState("idle");
  };

  async function save() {
    setState("saving");
    setError(null);
    try {
      const r = await api.saveSettings(value);
      setSaved({ temperature: r.temperature, maxTokens: r.maxTokens });
      setState("saved");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
      setState("idle");
    }
  }

  const temperatureNote = value.temperature === 0 ? t("gen.tempTested") : value.temperature <= 0.4 ? t("gen.tempSome") : t("gen.tempVaried");
  const tokenChoices: (number | null)[] = [null, ...MAX_TOKEN_CHOICES];

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <h2 className="font-medium">{t("gen.title")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("gen.intro")}</p>

      <label htmlFor="gen-temperature" className="mt-4 block text-xs text-muted-foreground">
        {t("gen.temperature")} <span className="font-medium text-foreground tabular-nums">{value.temperature.toFixed(1)}</span> · {temperatureNote}
      </label>
      <input
        id="gen-temperature"
        type="range"
        min={0}
        max={1}
        step={0.1}
        value={value.temperature}
        onChange={(e) => change({ temperature: Math.round(Number(e.target.value) * 10) / 10 })}
        className="mt-2 w-full accent-primary"
      />
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>{t("gen.tempLow")}</span>
        <span>{t("gen.tempHigh")}</span>
      </div>
      {!supportsTemperature(model) && <p className="mt-1 text-xs text-muted-foreground">{t("gen.noTemperature", { model: modelLabel(model) })}</p>}

      <fieldset className="mt-4">
        <legend className="mb-1.5 text-xs text-muted-foreground">{t("gen.maxTokens")}</legend>
        <div className="flex flex-wrap gap-1.5">
          {tokenChoices.map((n) => (
            <button
              key={String(n)}
              type="button"
              aria-pressed={value.maxTokens === n}
              onClick={() => change({ maxTokens: n })}
              className={cn("rounded-md border px-3 py-1.5 text-sm tabular-nums", value.maxTokens === n ? "border-primary/60 bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}
            >
              {n === null ? t("gen.noLimit") : n.toLocaleString(localeOf(language))}
            </button>
          ))}
        </div>
      </fieldset>

      {(value.temperature > 0 || (value.maxTokens !== null && value.maxTokens <= 2000)) && (
        <p className="mt-3 text-sm text-amber-700 dark:text-amber-400">
          {[value.temperature > 0 ? t("gen.warnTemp") : "", value.maxTokens !== null && value.maxTokens <= 2000 ? t("gen.warnTokens") : ""].filter(Boolean).join(" ")}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={state === "saving" || !changed}>
          {state === "saving" ? t("common.oneMoment") : t("common.save")}
        </Button>
        <Button variant="outline" onClick={() => change(TESTED_GENERATION)} disabled={isTested(value)}>
          {t("gen.reset")}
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
