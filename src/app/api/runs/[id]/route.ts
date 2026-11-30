import { getApp } from "@/lib/server/app";
import { errorResponse } from "@/lib/server/http";

/** A run: its status, what it waits for, its progress in plain words, and its report. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { runner } = getApp();
    const [view, progress] = await Promise.all([runner.view(id), runner.progress(id)]);
    return Response.json({ ...view, progress, working: runner.isActive(id) });
  } catch (error) {
    return errorResponse(error);
  }
}
