import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUser } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

/** A run: its status, what it waits for, its progress in plain words and as a flow of steps, and its report. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUser(request);
    const { runner, db } = getApp();
    await requireOwnedRun(await db(), id, user.id);
    const [view, progress] = await Promise.all([runner.view(id), runner.progress(id)]);
    const flow = await runner.flow(id, view.mode, view.status);
    return Response.json({ ...view, progress, flow, working: runner.isActive(id) });
  } catch (error) {
    return errorResponse(error);
  }
}
