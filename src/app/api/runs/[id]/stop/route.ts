import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUserForChange } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

/** The Stop button: a working run ends after its current step and keeps what it found. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUserForChange(request);
    await requireOwnedRun(await getApp().db(), id, user.id);
    await getApp().runner.stop(id);
    return Response.json({ ok: true }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}
