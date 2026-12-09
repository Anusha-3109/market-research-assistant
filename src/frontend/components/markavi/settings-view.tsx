"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { AdminAnalytics } from "@/frontend/components/markavi/admin-analytics";
import { AdminTokens } from "@/frontend/components/markavi/admin-tokens";
import { AdminDashboard } from "@/frontend/components/markavi/admin-dashboard";
import { AdminMonitoring } from "@/frontend/components/markavi/admin-monitoring";
import { AnswerStyleChoice } from "@/frontend/components/markavi/answer-style-choice";
import { HowItWorks, type HowItWorksFacts } from "@/frontend/components/markavi/how-it-works";
import { FeedbackDashboard } from "@/frontend/components/markavi/feedback-dashboard";
import { GenerationSettings } from "@/frontend/components/markavi/generation-settings";
import { ToolSwitches } from "@/frontend/components/markavi/tool-switches";
import { LearningSettings } from "@/frontend/components/markavi/learning-settings";
import type { ToolName } from "@/backend/sources/switches";
import { ModelChoice } from "@/frontend/components/markavi/model-choice";
import type { AnswerStyle } from "@/backend/agent/answer-style";
import type { Generation } from "@/backend/agent/generation";
import type { FeedbackStats } from "@/backend/feedback";
import type { ModelStat } from "@/backend/eval/results-page";
import { SpotlightGrid } from "@/frontend/components/markavi/spotlight-grid";

type Tab = "general" | "how" | "admin";
type AdminTab = "dashboard" | "analytics" | "monitoring" | "controls";

export interface AdminLimits {
  searches: number;
  pageReads: number;
  minutes: number;
  runsPerDay: number;
  costPerDay: number;
}

/** The Settings page: General (the research model and answers), How it works, and Admin for the owner only. */
export function SettingsView({
  model,
  style,
  stats,
  admin,
  limits,
  generation,
  feedback,
  disabledTools,
  toolKeys,
  learning,
  facts,
}: {
  model: string;
  style: AnswerStyle;
  stats: Record<string, ModelStat>;
  /** True for the owner, who sees the Admin tab. */
  admin: boolean;
  limits: AdminLimits;
  generation: Generation | null;
  feedback: FeedbackStats | null;
  disabledTools: ToolName[];
  toolKeys: Record<ToolName, boolean>;
  learning: boolean | null;
  /** The numbers the How it works tab states, from the app's settings and the saved evaluation. */
  facts: HowItWorksFacts;
}) {
  const t = useT();
  // A link such as /settings?tab=admin opens that tab (the owner only).
  const asked = useSearchParams().get("tab");
  const [tab, setTab] = useState<Tab>(asked === "admin" && admin ? "admin" : "general");
  const [adminTab, setAdminTab] = useState<AdminTab>("dashboard");
  const tabs: [Tab, string][] = [
    ["general", t("settings.general")],
    ["how", t("nav.howItWorks")],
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
            className={`-mb-px whitespace-nowrap border-b-2 px-0.5 py-2 ${tab === key ? "border-[var(--tile-accent)] font-medium text-[var(--tab-active)]" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {label}
            {key === "admin" && <span className="ml-1 text-[11px] text-muted-foreground">{t("settings.ownerOnly")}</span>}
          </button>
        ))}
      </div>
      <SpotlightGrid cards=".stat-tile" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "general" && (
          <div className="space-y-4">
            <ModelChoice initial={model} stats={stats} />
            <AnswerStyleChoice initial={style} />
          </div>
        )}
        {tab === "how" && <HowItWorks facts={facts} disabledTools={disabledTools} />}
        {tab === "admin" && admin && (
          <div className="space-y-4">
            <div role="group" aria-label={t("settings.admin")} className="flex gap-1">
              {(
                [
                  ["dashboard", t("adminTab.dashboard")],
                  ["analytics", t("adminTab.analytics")],
                  ["monitoring", t("adminTab.monitoring")],
                  ["controls", t("adminTab.controls")],
                ] as [AdminTab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={adminTab === key}
                  onClick={() => setAdminTab(key)}
                  className={`rounded-md border px-3 py-1 text-sm ${adminTab === key ? "pill-on" : "pill-off"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {adminTab === "dashboard" && <AdminDashboard limits={limits} />}
            {adminTab === "analytics" && <AdminAnalytics />}
            {adminTab === "analytics" && <AdminTokens />}
            {adminTab === "monitoring" && <AdminMonitoring />}
            {adminTab === "controls" && (
              <div className="space-y-4">
                {feedback && <FeedbackDashboard stats={feedback} />}
                {feedback && learning !== null && <LearningSettings initial={learning} stats={feedback.learning} />}
                {generation && <GenerationSettings initial={generation} model={model} />}
                <ToolSwitches initial={disabledTools} keys={toolKeys} />
              </div>
            )}
          </div>
        )}
      </SpotlightGrid>
    </div>
  );
}
