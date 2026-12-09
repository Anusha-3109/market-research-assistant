import { cookies } from "next/headers";
import { serverT } from "@/backend/i18n/server";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AppShell } from "@/frontend/components/markavi/app-shell";
import { SettingsView } from "@/frontend/components/markavi/settings-view";
import { answerStyle } from "@/backend/agent/answer-style";
import { DEFAULT_LIMITS } from "@/backend/agent/budget";
import { generationOf } from "@/backend/agent/generation";
import { chosenModel } from "@/backend/agent/models";
import { getConfig } from "@/backend/config";
import { getDatabase } from "@/backend/db";
import { feedbackStats } from "@/backend/feedback";
import { howItWorksFacts } from "@/backend/eval/how-it-works-facts";
import { loadEvaluationPage, modelStats } from "@/backend/eval/results-page";
import { accounts, SESSION_COOKIE } from "@/backend/server/auth";
import { loadDisabledTools } from "@/backend/sources/switches";
import { learningOn } from "@/backend/learning";

/** The tab's title in the page's language (from the cookie, like the rest of the page). */
export async function generateMetadata() {
  return { title: `${(await serverT())("nav.settings")} · Markavi` };
}

/** Read on the server: the account's settings, the evaluation numbers, the tools turned off, and for the owner only the admin numbers, temperature and token limit. */
async function Settings() {
  await connection(); // checked at request time: the session check reads the clock
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  const store = await accounts();
  const user = await store.userForSession(token);
  if (!user) redirect("/sign-in?next=%2Fsettings");
  const page = loadEvaluationPage();
  const config = getConfig();
  const owner = await store.isOwner(user.id);
  const saved = await store.settings(user.id);
  const disabledTools = await loadDisabledTools(await getDatabase());
  return (
    <SettingsView
      model={chosenModel(saved.model)}
      style={answerStyle(saved)}
      stats={modelStats(page)}
      admin={owner}
      limits={{
        searches: DEFAULT_LIMITS.searches,
        pageReads: DEFAULT_LIMITS.pageReads,
        minutes: Math.round(DEFAULT_LIMITS.activeMs / 60_000),
        runsPerDay: config.DAILY_RUN_LIMIT,
        costPerDay: config.DAILY_COST_LIMIT_USD,
      }}
      generation={owner ? generationOf(saved) : null}
      feedback={owner ? await feedbackStats(await getDatabase()) : null}
      disabledTools={disabledTools}
      facts={howItWorksFacts(page, DEFAULT_LIMITS, { runs: config.DAILY_RUN_LIMIT, costUsd: config.DAILY_COST_LIMIT_USD })}
      learning={owner ? await learningOn(await getDatabase()) : null}
      // Whether each tool can work at all (a key is set); never the key itself.
      toolKeys={{ firecrawl: Boolean(config.FIRECRAWL_API_KEY), serper: Boolean(config.SERPER_API_KEY), tavily: Boolean(config.TAVILY_API_KEY), free: true, sec: Boolean(config.SEC_EDGAR_USER_AGENT) }}
    />
  );
}

export default function SettingsPage() {
  return (
    <AppShell>
      <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">…</p>}>
        <Settings />
      </Suspense>
    </AppShell>
  );
}
