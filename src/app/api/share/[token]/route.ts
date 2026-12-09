import { noteEvent } from "@/backend/events";
import { ReportStore } from "@/backend/report/store";
import { getApp } from "@/backend/server/app";
import { errorResponse } from "@/backend/server/http";
import { ShareStore } from "@/backend/share/shares";

/** Kept out of caches, search engines and other sites' logs (the token is in the address). */
const HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

const notFound = () => Response.json({ error: "This link does not work. It may have expired or been turned off." }, { status: 404, headers: HEADERS });

/**
 * A shared report, read-only, without signing in: the report and its sources
 * and when the link stops working, nothing else. The only route that accepts
 * a share token. Every reason it does not open (unknown, expired, turned off,
 * report no longer saved, account gone) answers the same 404. The token is
 * never logged or recorded.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const app = getApp();
    const db = await app.db();
    const share = await new ShareStore(db).open(token);
    if (!share) return notFound();
    const report = await new ReportStore(db).loadReport(share.runId);
    if (!report) return notFound();
    noteEvent(app.db(), { level: "info", event: "share.opened", message: "A shared report was opened", userId: share.userId, detail: { runId: share.runId } });
    return Response.json({ report, expiresAt: share.expiresAt }, { headers: HEADERS });
  } catch (error) {
    return errorResponse(error, { route: "share" });
  }
}
