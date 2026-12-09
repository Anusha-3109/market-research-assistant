import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUser } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";
import { competitorLogo, pictureResponse } from "@/backend/sources/link-preview";

/**
 * A competitor's logo for its card in a market report. Only the website saved
 * with that competitor in this run's own report is read, never an address
 * from the request. 204 when the site offers no logo or cannot be read; 404
 * for another account's run, a deep-dive, or a competitor the report does not
 * have or that has no website.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; competitorId: string }> }) {
  let userId: string | undefined;
  try {
    const { id, competitorId } = await params;
    const user = await requireUser(request);
    userId = user.id;
    const { runner, db } = getApp();
    const client = await db();
    await requireOwnedRun(client, id, user.id);
    const report = (await runner.view(id)).report;
    const website = report?.mode === "market" ? report.body.competitors.find((c) => c.id === competitorId)?.website : null;
    if (!website) return Response.json({ error: "This competitor has no website in the report." }, { status: 404 });
    return pictureResponse(await competitorLogo(client, id, website));
  } catch (error) {
    return errorResponse(error, { userId, route: "competitor_logo" });
  }
}
