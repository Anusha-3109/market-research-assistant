import { connection } from "next/server";
import { z } from "zod";
import { analyticsStats } from "@/backend/admin/analytics";
import { isRange } from "@/backend/admin/dashboard";
import { getApp } from "@/backend/server/app";
import { requireOwner } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

/** The owner's Analytics for 7, 30, 90 or 365 days (?range=30). Anyone else: 404. */
export async function GET(request: Request) {
  await connection();
  try {
    await requireOwner(request);
    const range = Number(new URL(request.url).searchParams.get("range") ?? 30);
    if (!isRange(range)) throw new z.ZodError([{ code: "custom", message: "Range must be 7, 30, 90 or 365 days.", path: ["range"] }]);
    const analytics = await analyticsStats(await getApp().db(), range);
    return Response.json({ analytics }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, { route: "admin/analytics" });
  }
}
