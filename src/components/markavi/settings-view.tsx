"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/i18n-provider";
import { AdminDashboard } from "@/components/markavi/admin-dashboard";
import { AnswerStyleChoice } from "@/components/markavi/answer-style-choice";
import { FeedbackDashboard } from "@/components/markavi/feedback-dashboard";
import { GenerationSettings } from "@/components/markavi/generation-settings";
import { ToolSwitches } from "@/components/markavi/tool-switches";
import { LearningSettings } from "@/components/markavi/learning-settings";
import type { ToolName } from "@/lib/sources/switches";
import { HowItWorks, type HowItWorksFacts } from "@/components/markavi/how-it-works";
import { ModelChoice } from "@/components/markavi/model-choice";
import type { AdminStats } from "@/lib/admin/stats";
import type { AnswerStyle } from "@/lib/agent/answer-style";
import type { Generation } from "@/lib/agent/generation";
import type { FeedbackStats } from "@/lib/feedback";
import type { ModelStat } from "@/lib/eval/results-page";

type Tab = "general" | "how" | "admin";

/** The Settings page: General (the research model), How it works, and Admin for the owner only. */
export function SettingsView({
  model,
  style,
  stats,
  facts,
  admin,
  generation,
  feedback,
  disabledTools,
  toolKeys,
  learning,
}: {
  model: string;
  style: AnswerStyle;
  stats: Record<string, ModelStat>;
  facts: HowItWorksFacts;
  admin: AdminStats | null;
  generation: Generation | null;
  feedback: FeedbackStats | null;
  disabledTools: ToolName[];
  toolKeys: Record<ToolName, boolean>;
  learning: boolean | null;
}) {
  const t = useT();
  // A link such as /settings?tab=how (from Help) opens that tab.
  const asked = useSearchParams().get("tab");
  const [tab, setTab] = useState<Tab>(asked === "how" || (asked === "admin" && admin) ? asked : "general");
  const tabs: [Tab, string][] = [
    ["general", t("settings.general")],
    ["how", t("settings.how")],
    ...(admin ? ([["admin", t("settings.admin")]] as [Tab, string][]) : []),
  ];
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("nav.settings")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("settings.intro")}</p>
      </header>
      <div role="tablist" aria-label={t("nav.settings")} className="flex gap-4 overflow-x-auto overflow-y-hidden border-b text-sm [scrollbar-width:none]">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`panel-${key}`}
            onClick={() => setTab(key)}
            className={`-mb-px whitespace-nowrap border-b-2 px-0.5 py-2 ${tab === key ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {label}
            {key === "admin" && <span className="ml-1 text-[11px] text-muted-foreground">{t("settings.ownerOnly")}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "general" && (
          <div className="space-y-4">
            <ModelChoice initial={model} stats={stats} />
            <AnswerStyleChoice initial={style} />
          </div>
        )}
        {tab === "how" && <HowItWorks facts={facts} disabledTools={disabledTools} />}
        {tab === "admin" && admin && (
          <div className="space-y-4">
            <AdminDashboard stats={admin} />
            {feedback && <FeedbackDashboard stats={feedback} />}
            {feedback && learning !== null && <LearningSettings initial={learning} stats={feedback.learning} />}
            {generation && <GenerationSettings initial={generation} model={model} />}
            <ToolSwitches initial={disabledTools} keys={toolKeys} />
          </div>
        )}
      </div>
    </div>
  );
}
