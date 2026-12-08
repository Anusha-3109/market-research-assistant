import { connection } from "next/server";
import { z } from "zod";
import { isRange } from "@/lib/admin/dashboard";
import { anthropicTokens } from "@/lib/admin/tokens";
import { getApp } from "@/lib/server/app";
import { requireOwner } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";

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
