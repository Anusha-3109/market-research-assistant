import { connection } from "next/server";
import { checkHealth } from "@/lib/admin/health";
import { monitoringView } from "@/lib/admin/monitoring";
import { getConfig } from "@/lib/config";
import { getApp, settleStuckRuns } from "@/lib/server/app";
import { requireOwner } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";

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
