"use client";

import { useState } from "react";
import { useT } from "@/components/i18n-provider";
import { Button } from "@/components/ui/button";
import { LENGTHS, TONES, type AnswerStyle, type Length, type Tone } from "@/lib/agent/answer-style";
import { api, ApiError } from "@/lib/client/api";
import type { MessageKey } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

function Choice<T extends string>({ label, options, value, onChange, keyOf }: { label: string; options: readonly T[]; value: T; onChange: (v: T) => void; keyOf: (v: T) => MessageKey }) {
  const t = useT();
  return (
    <fieldset className="mt-3">
      <legend className="mb-1.5 text-xs text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            onClick={() => onChange(o)}
            className={cn("rounded-md border px-3 py-1.5 text-sm", o === value ? "border-primary/60 bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}
          >
            {t(keyOf(o))}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Settings, General: how Ask words its answers. Only the wording changes; the rules and checks stay the same. */
export function AnswerStyleChoice({ initial }: { initial: AnswerStyle }) {
  const t = useT();
  const [style, setStyle] = useState<AnswerStyle>(initial);
  const [saved, setSaved] = useState<AnswerStyle>(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const changed = style.tone !== saved.tone || style.length !== saved.length;

  async function save() {
    setState("saving");
    setError(null);
    try {
      const r = await api.saveSettings(style);
      setSaved({ tone: r.tone as Tone, length: r.length as Length });
      setState("saved");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
      setState("idle");
    }
  }

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <h2 className="font-medium">{t("style.title")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("style.intro")}</p>
      <Choice label={t("style.tone")} options={TONES} value={style.tone} keyOf={(v) => `style.tone.${v}` as MessageKey} onChange={(tone) => (setStyle((s) => ({ ...s, tone })), setState("idle"))} />
      <Choice label={t("style.length")} options={LENGTHS} value={style.length} keyOf={(v) => `style.length.${v}` as MessageKey} onChange={(length) => (setStyle((s) => ({ ...s, length })), setState("idle"))} />
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={save} disabled={state === "saving" || !changed}>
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
