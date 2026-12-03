"use client";

import { ArrowRight, Building2, MapPin } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_AGENT_MODEL, modelLabel } from "@/lib/agent/models";
import { limitNotice, type LimitNotice } from "@/lib/auth/limits";
import { api, ApiError } from "@/lib/client/api";
import { exampleFromQuery } from "@/lib/help";
import type { MessageKey } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

type Mode = "market" | "deep_dive";

const MODES: Record<Mode, { title: MessageKey; icon: typeof MapPin; description: MessageKey; fields: [string, MessageKey, string][]; note: MessageKey; button: MessageKey }> = {
  market: {
    title: "start.market",
    icon: MapPin,
    description: "start.marketDescription",
    fields: [
      ["product", "start.product", "AI meeting assistant"],
      ["country", "start.country", "Germany"],
    ],
    note: "start.marketNote",
    button: "start.marketButton",
  },
  deep_dive: {
    title: "start.deepDive",
    icon: Building2,
    description: "start.deepDescription",
    fields: [
      ["company", "start.company", "Cerence (CRNC)"],
      ["market", "start.marketField", "In-car voice AI"],
    ],
    note: "start.deepNote",
    button: "start.deepButton",
  },
};

export function StartForm() {
  const { t, language } = useI18n();
  const router = useRouter();
  // An example from the Help page (?example=...) fills the form; the user still presses Start.
  const example = exampleFromQuery(`?${useSearchParams().toString()}`);
  const [mode, setMode] = useState<Mode>(example?.mode ?? "market");
  const [values, setValues] = useState<Record<string, string>>(example ? { ...example.values } : {});
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState<LimitNotice | null>(null);
  const [model, setModel] = useState<string>(DEFAULT_AGENT_MODEL);
  // SEC EDGAR turned off in Settings (Admin): the deep-dive cannot start (the server checks it too).
  const [secOff, setSecOff] = useState(false);
  const config = MODES[mode];

  useEffect(() => {
    api.account().then(
      (info) => setLimit(limitNotice(info.today, info.limits, new Date(), { runs: true }, t)),
      () => undefined, // no notice if the account cannot be read; the server still checks the limit
    );
    // The model chosen in Settings; the server uses the same one for the run.
    api.settings().then(
      (s) => {
        setModel(s.model);
        setSecOff(s.disabledTools?.includes("sec") ?? false);
      },
      () => undefined,
    );
  }, [t]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblems([]);
    try {
      const request =
        mode === "market"
          ? { mode, input: { product: values.product ?? "", country: values.country ?? "" } }
          : { mode, input: { company: values.company ?? "", market: values.market ?? "" } };
      const { runId, warnings } = await api.start(request);
      router.push(`/runs/${runId}${warnings.length ? `?warning=${encodeURIComponent(warnings[0])}` : ""}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        const account = await api.account().catch(() => null);
        const notice = account && limitNotice(account.today, account.limits, new Date(), { runs: true }, t);
        if (notice) setLimit(notice);
        else setProblems([error.message]);
      } else {
        setProblems(error instanceof ApiError && error.problems.length ? error.problems : [(error as Error).message]);
      }
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-xl">
      <div role="tablist" aria-label={t("start.mode")} className="mx-auto mb-4 flex w-fit gap-1 rounded-lg border bg-card p-1">
        {(Object.keys(MODES) as Mode[]).map((m) => {
          const Icon = MODES[m].icon;
          return (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setProblems([]);
              }}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors",
                mode === m ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {t(MODES[m].title)}
            </button>
          );
        })}
      </div>

      <form onSubmit={submit} className="rounded-xl border bg-card p-5 shadow-sm">
        <p className="mb-4 text-sm text-muted-foreground">{t(config.description)}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {config.fields.map(([key, label, placeholder]) => (
            <div key={key} className="grid gap-1.5">
              <Label htmlFor={key} className="text-xs text-muted-foreground">
                {t(label)}
              </Label>
              <Input
                id={key}
                value={values[key] ?? ""}
                placeholder={placeholder}
                maxLength={120}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                aria-invalid={problems.some((p) => p.toLowerCase().startsWith(t(label).split(" ")[0].toLowerCase()))}
              />
            </div>
          ))}
        </div>
        {mode === "deep_dive" && secOff && (
          <p role="status" className="mt-3 rounded-lg border bg-muted/60 px-3 py-2.5 text-sm">
            {t("start.deepDiveOff")}
          </p>
        )}
        {limit && (
          <div role="status" className="mt-3 rounded-lg border bg-muted/60 px-3 py-2.5 text-sm">
            <p className="font-medium">{limit.title}</p>
            <p className="mt-0.5 text-muted-foreground">{limit.detail}</p>
          </div>
        )}
        {problems.length > 0 && (
          <ul role="alert" className="mt-3 space-y-1 text-sm text-destructive">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {t(config.note)}{" "}
            <span className="whitespace-nowrap">
              {t("start.model", { model: modelLabel(model) })} ·{" "}
              <Link href="/settings" className="text-foreground underline-offset-4 hover:underline">
                {t("start.changeInSettings")}
              </Link>
            </span>{" "}
            {/* The report is written in the language chosen now (saved with the run). */}
            {t("start.writtenIn", { language: t(`lang.name.${language}`) })}
          </span>
          <Button type="submit" disabled={busy || limit !== null || (mode === "deep_dive" && secOff)}>
            {busy ? t("start.starting") : t(config.button)}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </form>
      <p className="mt-3 text-center text-sm">
        <Link href="/help" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          {t("start.newHere")}
        </Link>
      </p>
    </div>
  );
}
