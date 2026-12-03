import { connection } from "next/server";
import { z } from "zod";
import { dashboardStats, isRange } from "@/lib/admin/dashboard";
import { servicesStatus } from "@/lib/admin/services";
import { getConfig } from "@/lib/config";
import { getApp } from "@/lib/server/app";
import { requireOwner } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";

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
