import { connection } from "next/server";
import { z } from "zod";
import { isRange } from "@/backend/admin/dashboard";
import { anthropicTokens } from "@/backend/admin/tokens";
import { getApp } from "@/backend/server/app";
import { requireOwner } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

/** The owner's token tracker for 7, 30, 90 or 365 days (?range=30): Claude tokens and cost per day and model. Anyone else: 404. */
export async function GET(request: Request) {
  await connection();
  try {
    await requireOwner(request);
    const range = Number(new URL(request.url).searchParams.get("range") ?? 30);
    if (!isRange(range)) throw new z.ZodError([{ code: "custom", message: "Range must be 7, 30, 90 or 365 days.", path: ["range"] }]);
    const tokens = await anthropicTokens(await getApp().db(), range);
    return Response.json({ tokens }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, { route: "admin/tokens" });
  }
}
