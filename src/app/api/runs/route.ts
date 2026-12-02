import { chosenModel } from "@/lib/agent/models";
import { checkDailyLimits } from "@/lib/auth/accounts";
import { getApp } from "@/lib/server/app";
import { accounts, requireUser, requireUserForChange } from "@/lib/server/auth";
import { errorResponse, readJson, startSchema } from "@/lib/server/http";

/** Your runs, newest first. */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    return Response.json({ runs: await getApp().runner.list(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Starts a research run in the background. 202 with the run ID; 400 with plain problems for invalid input; 429 at the daily limit. */
export async function POST(request: Request) {
  try {
    const user = await requireUserForChange(request);
    const body = startSchema.parse(await readJson(request));
    const app = getApp();
    const { dailyRuns, dailyCostUsd } = app.settings();
    await checkDailyLimits(await accounts(), user.id, { runs: dailyRuns, costUsd: dailyCostUsd });
    // The model chosen in Settings, unless the request names one (already checked against the list).
    const model = chosenModel(body.model ?? (await (await accounts()).settings(user.id)).model);
    const { runId, warnings } = await app.runner.startInBackground(body.mode, body.input, user.id, model);
    return Response.json({ runId, warnings }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}
