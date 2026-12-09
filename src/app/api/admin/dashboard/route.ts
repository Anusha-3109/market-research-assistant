import { connection } from "next/server";
import { z } from "zod";
import { dashboardStats, isRange } from "@/backend/admin/dashboard";
import { servicesStatus } from "@/backend/admin/services";
import { getConfig } from "@/backend/config";
import { getApp } from "@/backend/server/app";
import { requireOwner } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

/** The owner's dashboard for 7, 30, 90 or 365 days (?range=30), with the data services' status. Anyone else: 404. */
export async function GET(request: Request) {
  await connection();
  try {
    await requireOwner(request);
    const range = Number(new URL(request.url).searchParams.get("range") ?? 30);
    if (!isRange(range)) throw new z.ZodError([{ code: "custom", message: "Range must be 7, 30, 90 or 365 days.", path: ["range"] }]);
    const [dashboard, services] = await Promise.all([dashboardStats(await getApp().db(), range), servicesStatus(getConfig())]);
    return Response.json({ dashboard, services }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, { route: "admin/dashboard" });
  }
}
