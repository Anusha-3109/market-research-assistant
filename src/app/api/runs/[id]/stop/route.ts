import { getApp } from "@/lib/server/app";
import { errorResponse } from "@/lib/server/http";

/** The Stop button: a working run ends after its current step and keeps what it found. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await getApp().runner.stop(id);
    return Response.json({ ok: true }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}
