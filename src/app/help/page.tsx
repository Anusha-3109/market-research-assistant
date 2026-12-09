import { cookies } from "next/headers";
import { serverT } from "@/backend/i18n/server";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AppShell } from "@/frontend/components/markavi/app-shell";
import { HelpView } from "@/frontend/components/markavi/help-view";
import { MAX_QUESTIONS_PER_REPORT } from "@/backend/agent/ask";
import { DEFAULT_LIMITS } from "@/backend/agent/budget";
import { getConfig } from "@/backend/config";
import { accounts, SESSION_COOKIE } from "@/backend/server/auth";

/** The tab's title in the page's language (from the cookie, like the rest of the page). */
export async function generateMetadata() {
  return { title: `${(await serverT())("nav.help")} · Markavi` };
}

/** The Help page; its numbers come from the app's settings, so the text stays true. */
async function Help() {
  await connection(); // checked at request time: the session check reads the clock
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  const user = await (await accounts()).userForSession(token);
  if (!user) redirect("/sign-in?next=%2Fhelp");
  const config = getConfig();
  return (
    <HelpView
      facts={{
        dailyRuns: config.DAILY_RUN_LIMIT,
        dailyCostUsd: config.DAILY_COST_LIMIT_USD,
        runCostUsd: DEFAULT_LIMITS.costUsd,
        runMinutes: Math.round(DEFAULT_LIMITS.activeMs / 60_000),
        questionsPerReport: MAX_QUESTIONS_PER_REPORT,
      }}
    />
  );
}

export default function HelpPage() {
  return (
    <AppShell>
      <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">…</p>}>
        <Help />
      </Suspense>
    </AppShell>
  );
}
