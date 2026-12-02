import { getApp } from "@/lib/server/app";
import { requireOwnedRun, requireUser } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";
import { usageBreakdown } from "@/lib/usage/breakdown";
import { UsageRecorder } from "@/lib/usage/recorder";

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
