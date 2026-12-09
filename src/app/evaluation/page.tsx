import { cookies } from "next/headers";
import { serverT } from "@/backend/i18n/server";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AppShell } from "@/frontend/components/markavi/app-shell";
import { EvaluationView } from "@/frontend/components/markavi/evaluation-view";
import { loadEvaluationPage } from "@/backend/eval/results-page";
import { requestLanguage } from "@/backend/i18n/server";
import { translator } from "@/backend/i18n/translate";
import { accounts, SESSION_COOKIE } from "@/backend/server/auth";

/** The tab's title in the page's language (from the cookie, like the rest of the page). */
export async function generateMetadata() {
  return { title: `${(await serverT())("nav.evaluation")} · Markavi` };
}

/** Reads the saved evaluation files on the server; the session is checked here, not only by the proxy. */
async function Evaluation() {
  await connection(); // checked at request time: the session check reads the clock
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  const user = await (await accounts()).userForSession(token);
  if (!user) redirect("/sign-in?next=%2Fevaluation");
  const language = await requestLanguage();
  return <EvaluationView data={loadEvaluationPage()} tr={translator(language)} language={language} />;
}

export default function EvaluationPage() {
  return (
    <AppShell>
      <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading…</p>}>
        <Evaluation />
      </Suspense>
    </AppShell>
  );
}
