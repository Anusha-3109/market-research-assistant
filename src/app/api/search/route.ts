import { getApp } from "@/backend/server/app";
import { requireUser } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";
import { searchIndex } from "@/backend/search/search";

/**
 * The names in your saved reports, for Search (Ctrl+K): reports, competitors
 * and deep-dive companies. Only your own reports; what you type is matched in
 * the browser and never sent here.
 */
export async function GET(request: Request) {
  let userId: string | undefined;
  try {
    const user = await requireUser(request);
    userId = user.id;
    const db = await getApp().db();
    return Response.json({ items: await searchIndex(db, user.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, { userId, route: "search" });
  }
}
