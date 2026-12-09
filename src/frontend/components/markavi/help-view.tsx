"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useT } from "@/frontend/components/i18n-provider";
import { SpotlightGrid } from "@/frontend/components/markavi/spotlight-grid";
import type { HelpFacts } from "@/backend/help";
import type { MessageKey } from "@/backend/i18n/translate";

const STEPS: [MessageKey, MessageKey][] = [
  ["help.step1", "help.step1Line"],
  ["help.step2", "help.step2Line"],
  ["help.step3", "help.step3Line"],
  ["help.step4", "help.step4Line"],
  ["help.step5", "help.step5Line"],
];

const TOPICS: MessageKey[] = ["mode", "sources", "pauses", "ask", "downloads", "limits", "data"].map((k) => `help.${k}` as MessageKey);

/** The Help page: how to use Markavi, in fixed text (no model call, nothing spent). */
export function HelpView({ facts }: { facts: HelpFacts }) {
  const t = useT();
  const values = {
    runs: facts.dailyRuns,
    dailyCost: `$${facts.dailyCostUsd.toFixed(2)}`,
    runCost: `$${facts.runCostUsd.toFixed(2)}`,
    minutes: facts.runMinutes,
    questions: facts.questionsPerReport,
  };
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("help.title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("help.intro")}</p>
      </header>

      <SpotlightGrid cards="ol > li">
        <ol className="grid gap-2 sm:grid-cols-5" aria-label={t("help.stepsLabel")}>
          {STEPS.map(([title, line], i) => (
            <li key={title} className="rounded-lg border bg-card p-3">
              <span className="text-xs text-muted-foreground">{i + 1}</span>
              <p className="text-sm font-medium">{t(title)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t(line)}</p>
            </li>
          ))}
        </ol>
      </SpotlightGrid>

      <div className="flex flex-wrap gap-2">
        <Link href="/?example=market" className="inline-flex items-center gap-1.5 rounded-md border bg-card px-3 py-1.5 text-sm hover:bg-muted">
          {t("help.tryMarket")} <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
        <Link href="/?example=deep_dive" className="inline-flex items-center gap-1.5 rounded-md border bg-card px-3 py-1.5 text-sm hover:bg-muted">
          {t("help.tryDeep")} <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
        <p className="w-full text-xs text-muted-foreground">{t("help.tryNote")}</p>
      </div>

      <div className="space-y-2">
        {TOPICS.map((key, i) => (
          <details key={key} open={i === 0} className="group rounded-lg border bg-card px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">{t(`${key}.q` as MessageKey)}</summary>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(`${key}.a` as MessageKey, values)}</p>
          </details>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">
        {t("help.technical")}{" "}
        <Link href="/flow" className="text-foreground underline underline-offset-4">
          {t("help.technicalLink")}
        </Link>
      </p>
    </div>
  );
}
