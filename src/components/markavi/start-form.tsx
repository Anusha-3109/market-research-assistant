"use client";

import { ArrowRight, Building2, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ModelChoice } from "@/components/markavi/model-choice";
import { DEFAULT_AGENT_MODEL, type AgentModelId } from "@/lib/agent/models";
import { limitNotice, type LimitNotice } from "@/lib/auth/limits";
import type { ModelStat } from "@/lib/eval/results-page";
import { api, ApiError } from "@/lib/client/api";
import { cn } from "@/lib/utils";

type Mode = "market" | "deep_dive";

const MODES: Record<Mode, { title: string; icon: typeof MapPin; description: string; fields: [string, string, string][]; note: string; button: string }> = {
  market: {
    title: "Market for a product",
    icon: MapPin,
    description: "Find who really competes in a country, and read their prices from their own websites.",
    fields: [
      ["product", "Product", "AI meeting assistant"],
      ["country", "Country", "Germany"],
    ],
    note: "You review the competitor list before the report is written.",
    button: "Start research",
  },
  deep_dive: {
    title: "Incumbent deep-dive",
    icon: Building2,
    description: "Analyse a listed company that leads the market, from its SEC filings, earnings releases and news.",
    fields: [
      ["company", "Company and ticker", "Cerence (CRNC)"],
      ["market", "Market", "In-car voice AI"],
    ],
    note: "Ends with the gaps a small company could fill.",
    button: "Analyse company",
  },
};

export function StartForm({ modelStats = {} }: { modelStats?: Record<string, ModelStat> }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("market");
  const [model, setModel] = useState<AgentModelId>(DEFAULT_AGENT_MODEL);
  const [values, setValues] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState<LimitNotice | null>(null);
  const config = MODES[mode];

  useEffect(() => {
    api.account().then(
      (info) => setLimit(limitNotice(info.today, info.limits, new Date())),
      () => undefined, // no notice if the account cannot be read; the server still checks the limit
    );
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblems([]);
    try {
      const request =
        mode === "market"
          ? { mode, input: { product: values.product ?? "", country: values.country ?? "" }, model }
          : { mode, input: { company: values.company ?? "", market: values.market ?? "" }, model };
      const { runId, warnings } = await api.start(request);
      router.push(`/runs/${runId}${warnings.length ? `?warning=${encodeURIComponent(warnings[0])}` : ""}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        const account = await api.account().catch(() => null);
        const notice = account && limitNotice(account.today, account.limits, new Date());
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
      <div role="tablist" aria-label="Research mode" className="mx-auto mb-4 flex w-fit gap-1 rounded-lg border bg-card p-1">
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
              {MODES[m].title}
            </button>
          );
        })}
      </div>

      <form onSubmit={submit} className="rounded-xl border bg-card p-5 shadow-sm">
        <p className="mb-4 text-sm text-muted-foreground">{config.description}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {config.fields.map(([key, label, placeholder]) => (
            <div key={key} className="grid gap-1.5">
              <Label htmlFor={key} className="text-xs text-muted-foreground">
                {label}
              </Label>
              <Input
                id={key}
                value={values[key] ?? ""}
                placeholder={placeholder}
                maxLength={120}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                aria-invalid={problems.some((p) => p.toLowerCase().startsWith(label.split(" ")[0].toLowerCase()))}
              />
            </div>
          ))}
        </div>
        <ModelChoice value={model} onChange={setModel} stats={modelStats} />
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
          <span className="text-xs text-muted-foreground">{config.note}</span>
          <Button type="submit" disabled={busy || limit !== null}>
            {busy ? "Starting…" : config.button}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </form>
    </div>
  );
}
