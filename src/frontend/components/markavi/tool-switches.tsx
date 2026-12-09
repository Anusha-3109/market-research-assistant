"use client";

import { useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { Button } from "@/frontend/components/ui/button";
import { api, ApiError } from "@/frontend/lib/client/api";
import { SEARCH_TOOLS, TOOLS, type ToolName } from "@/backend/sources/switches";
import type { MessageKey } from "@/backend/i18n/translate";
import { cn } from "@/frontend/lib/utils";

/**
 * Settings, Admin (the owner only): turn the tools that fetch information on or off for
 * every account's new runs. The last search tool cannot be turned off; runs already
 * started keep the tools they started with.
 */
export function ToolSwitches({ initial, keys }: { initial: ToolName[]; keys: Record<ToolName, boolean> }) {
  const t = useT();
  const [off, setOff] = useState<ToolName[]>(initial);
  const [saved, setSaved] = useState<ToolName[]>(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const changed = off.join() !== saved.join();
  const searchOn = SEARCH_TOOLS.filter((tool) => !off.includes(tool));

  const toggle = (tool: ToolName) => {
    setOff((list) => (list.includes(tool) ? list.filter((x) => x !== tool) : TOOLS.filter((x) => x === tool || list.includes(x))));
    setState("idle");
  };

  async function save(next: ToolName[] = off) {
    setState("saving");
    setError(null);
    try {
      const r = await api.saveSettings({ disabledTools: next });
      setOff(r.disabledTools ?? next);
      setSaved(r.disabledTools ?? next);
      setState("saved");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
      setState("idle");
    }
  }

  const warnings: MessageKey[] = [
    ...(off.includes("firecrawl") ? (["tools.warnFirecrawl"] as const) : []),
    ...(off.includes("free") ? (["tools.warnFree"] as const) : []),
    ...(off.includes("sec") ? (["tools.warnSec"] as const) : []),
  ];

  return (
    <section className="surface-card p-5">
      <h2 className="font-medium">{t("tools.title")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("tools.intro")}</p>
      <ul className="mt-4 divide-y rounded-lg border">
        {TOOLS.map((tool) => {
          const on = !off.includes(tool);
          const locked = on && SEARCH_TOOLS.includes(tool) && searchOn.length === 1;
          return (
            <li key={tool} className="flex items-start justify-between gap-4 px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">{t(`tools.name.${tool}` as MessageKey)}</p>
                <p className="text-xs text-muted-foreground">
                  {t(`tools.about.${tool}` as MessageKey)}
                  {!keys[tool] && <span className="text-amber-700 dark:text-amber-400"> {t("tools.noKey")}</span>}
                  {locked && <span> {t("tools.locked")}</span>}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={t(`tools.name.${tool}` as MessageKey)}
                disabled={locked || state === "saving"}
                onClick={() => toggle(tool)}
                className={cn(
                  "relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                  on ? "border-primary bg-primary" : "bg-muted",
                )}
              >
                <span className={cn("inline-block size-3.5 rounded-full bg-background shadow transition-transform", on ? "translate-x-4" : "translate-x-0.5")} />
              </button>
            </li>
          );
        })}
      </ul>
      {warnings.length > 0 && <p className="mt-3 text-sm text-amber-700 dark:text-amber-400">{warnings.map((w) => t(w)).join(" ")}</p>}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={() => save()} disabled={state === "saving" || !changed}>
          {state === "saving" ? t("common.oneMoment") : t("common.save")}
        </Button>
        <Button variant="outline" onClick={() => save([])} disabled={state === "saving" || (off.length === 0 && saved.length === 0)}>
          {t("tools.allOn")}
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
