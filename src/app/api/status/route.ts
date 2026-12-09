import { connection } from "next/server";
import { checkHealth } from "@/backend/admin/health";
import { getConfig } from "@/backend/config";
import { getApp, settleStuckRuns } from "@/backend/server/app";
import { ownerOrNull } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

/**
 * Health check for Google's uptime check: {"status":"ok"} or a 503, nothing
 * else, without signing in. Spends no model call or search credit. Signed in
 * as the owner, the answer adds the details (database speed, which keys are
 * set, credits left, slow or stuck runs, the revision), never a key.
 */
export async function GET(request: Request) {
  await connection(); // checked at request time, never at build
  try {
    const health = await checkHealth(await getApp().db(), getConfig(), { settleStuck: settleStuckRuns });
    const status = health.ok ? 200 : 503;
    const headers = { "Cache-Control": "no-store" };
    if (await ownerOrNull(request).catch(() => null)) return Response.json({ status: health.ok ? "ok" : "down", health }, { status, headers });
    return Response.json({ status: health.ok ? "ok" : "down" }, { status, headers });
  } catch (error) {
    errorResponse(error, { route: "status" });
    return Response.json({ status: "down" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
