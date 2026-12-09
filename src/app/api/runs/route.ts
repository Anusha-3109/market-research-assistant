import { generationOf, TESTED_GENERATION } from "@/backend/agent/generation";
import { chosenModel } from "@/backend/agent/models";
import { checkDailyLimits } from "@/backend/auth/accounts";
import { getApp } from "@/backend/server/app";
import { DEEP_DIVE_OFF, loadDisabledTools, ToolSwitchError } from "@/backend/sources/switches";
import { accounts, requireUser, requireUserForChange } from "@/backend/server/auth";
import { errorResponse, readJson, startSchema } from "@/backend/server/http";
import { asLanguage, LANGUAGE_COOKIE } from "@/backend/i18n/languages";

const languageCookie = (request: Request) =>
  request.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${LANGUAGE_COOKIE}=`))?.slice(LANGUAGE_COOKIE.length + 1);

/** Your runs, newest first. */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    return Response.json({ runs: await getApp().runner.list(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Starts a research run in the background. 202 with the run ID; 400 with plain problems for invalid input
 * or a deep-dive while SEC EDGAR is turned off; 429 at the daily limit.
 */
export async function POST(request: Request) {
  let userId: string | undefined;
  try {
    const user = await requireUserForChange(request);
    userId = user.id;
    const body = startSchema.parse(await readJson(request));
    const app = getApp();
    const { dailyRuns, dailyCostUsd } = app.settings();
    await checkDailyLimits(await accounts(), user.id, { runs: dailyRuns, costUsd: dailyCostUsd });
    // The model chosen in Settings, unless the request names one (already checked against the list).
    const store = await accounts();
    const saved = await store.settings(user.id);
    const model = chosenModel(body.model ?? saved.model);
    // Temperature and token limit: the owner's own, everyone else the tested values.
    const generation = (await store.isOwner(user.id)) ? generationOf(saved) : TESTED_GENERATION;
    // The tools the owner turned off (Settings, Admin) apply to every account's new runs.
    const disabledTools = await loadDisabledTools(await app.db());
    if (body.mode === "deep_dive" && disabledTools.includes("sec")) throw new ToolSwitchError(DEEP_DIVE_OFF);
    // The report is written in the account's language (or the page's, before one was saved).
    const language = asLanguage(saved.language ?? languageCookie(request));
    const { runId, warnings } = await app.runner.startInBackground(body.mode, body.input, user.id, model, generation, disabledTools, language);
    return Response.json({ runId, warnings }, { status: 202 });
  } catch (error) {
    return errorResponse(error, { userId, route: "runs" });
  }
}
