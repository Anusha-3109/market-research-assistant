import { connection } from "next/server";
import { checkHealth } from "@/backend/admin/health";
import { monitoringView } from "@/backend/admin/monitoring";
import { getConfig } from "@/backend/config";
import { getApp, settleStuckRuns } from "@/backend/server/app";
import { requireOwner } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

/** The owner's Monitoring tab: health now, the latest events, the last 24 hours. Anyone else: 404. */
export async function GET(request: Request) {
  await connection();
  try {
    await requireOwner(request);
    const db = await getApp().db();
    return Response.json(await monitoringView(db, await checkHealth(db, getConfig(), { settleStuck: settleStuckRuns })), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, { route: "admin/monitoring" });
  }
}
