import { getApp } from "@/backend/server/app";
import { accounts, clearedSessionCookie, requireUser, requireUserForChange, sessionToken } from "@/backend/server/auth";
import { changePasswordSchema, deleteAccountSchema, errorResponse, readJson } from "@/backend/server/http";

/** The signed-in account: email, devices signed in, and today's use against the daily limits. */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const store = await accounts();
    const { dailyRuns, dailyCostUsd } = getApp().settings();
    return Response.json({
      user,
      sessions: await store.sessionCount(user.id),
      today: await store.usageToday(user.id),
      limits: { runs: dailyRuns, costUsd: dailyCostUsd },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Changes the password; every other device is signed out. */
export async function PATCH(request: Request) {
  try {
    const user = await requireUserForChange(request);
    const body = changePasswordSchema.parse(await readJson(request));
    await (await accounts()).changePassword(user.id, user.email, body.currentPassword, body.newPassword, sessionToken(request) ?? "");
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Deletes the account with all its runs, reports and questions. Needs the password and the word DELETE. */
export async function DELETE(request: Request) {
  try {
    const user = await requireUserForChange(request);
    const body = deleteAccountSchema.parse(await readJson(request));
    await (await accounts()).deleteAccount(user.id, body.password);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": clearedSessionCookie(request) } });
  } catch (error) {
    return errorResponse(error);
  }
}
