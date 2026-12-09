import { compareReports, CompareModeError } from "@/backend/report/compare";
import { ReportStore } from "@/backend/report/store";
import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUser } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

/**
 * Two of your saved reports side by side: GET /api/compare?a=<runId>&b=<runId>.
 * Compared in code (no model, nothing fetched). 400 for a missing or repeated
 * ID, or a market report with a deep-dive; 404 when either report is another
 * account's, does not exist or was not saved.
 */
export async function GET(request: Request) {
  let userId: string | undefined;
  try {
    const user = await requireUser(request);
    userId = user.id;
    const params = new URL(request.url).searchParams;
    const ids = [params.get("a"), params.get("b")];
    if (!ids[0] || !ids[1] || ids[0] === ids[1]) return Response.json({ error: "Choose two different reports to compare." }, { status: 400 });
    const db = await getApp().db();
    const store = new ReportStore(db);
    const [a, b] = await Promise.all(
      (ids as string[]).map(async (id) => {
        await requireOwnedRun(db, id, user.id);
        return store.loadReport(id);
      }),
    );
    if (!a || !b) return Response.json({ error: "Only saved reports can be compared." }, { status: 404 });
    return Response.json({ a, b, comparison: compareReports(a, b) });
  } catch (error) {
    if (error instanceof CompareModeError) return Response.json({ error: error.message }, { status: 400 });
    return errorResponse(error, { userId, route: "compare" });
  }
}
