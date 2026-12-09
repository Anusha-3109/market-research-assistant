import { reportChanges } from "@/backend/report/changes";
import { ReportStore } from "@/backend/report/store";
import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUser } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

/**
 * What changed since your last saved report on the same research. Compared in
 * code, never by the model. `earlier` is null when there is no earlier saved
 * report (or this run has no report yet); 404 for another account's run.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let userId: string | undefined;
  try {
    const { id } = await params;
    const user = await requireUser(request);
    userId = user.id;
    const { runner, db } = getApp();
    const client = await db();
    await requireOwnedRun(client, id, user.id);
    const report = (await runner.view(id)).report;
    const store = new ReportStore(client);
    const earlier = report ? await store.earlierSavedRun(id, user.id) : null;
    const before = earlier ? await store.loadReport(earlier.runId) : null;
    if (!report || !earlier || !before) return Response.json({ earlier: null, changes: [] });
    return Response.json({
      earlier: { runId: earlier.runId, createdAt: earlier.createdAt, title: before.title },
      changes: reportChanges(before, report),
    });
  } catch (error) {
    return errorResponse(error, { userId, route: "run_changes" });
  }
}
