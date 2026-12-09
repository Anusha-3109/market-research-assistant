import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUser } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";
import { usageBreakdown } from "@/backend/usage/breakdown";
import { UsageRecorder } from "@/backend/usage/recorder";

/**
 * A run's usage for its Usage panel: totals, cost by step, tool calls by
 * provider, a timeline and every call (research and Ask). Only the run's owner.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUser(request);
    const db = await getApp().db();
    await requireOwnedRun(db, id, user.id);
    const recorder = new UsageRecorder(db);
    const [research, ask] = await Promise.all([recorder.listRun(id), recorder.listRun(`ask:${id}`)]);
    return Response.json(usageBreakdown(id, [...research, ...ask]));
  } catch (error) {
    return errorResponse(error);
  }
}
