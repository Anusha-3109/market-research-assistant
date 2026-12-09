import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUser } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";
import { pictureResponse, previewPicture } from "@/backend/sources/link-preview";

/**
 * The preview picture of one of the run's sources, for its link preview card.
 * Only a source in this run's own report is read, never an address from the
 * request. 204 when the page offers no picture or cannot be read; 404 for
 * another account's run or a source the report does not have.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; sourceId: string }> }) {
  let userId: string | undefined;
  try {
    const { id, sourceId } = await params;
    const user = await requireUser(request);
    userId = user.id;
    const { runner, db } = getApp();
    const client = await db();
    await requireOwnedRun(client, id, user.id);
    const view = await runner.view(id);
    const source = view.report?.sources.find((s) => s.id === sourceId);
    if (!source) return Response.json({ error: "This source is not in the report." }, { status: 404 });
    return pictureResponse(await previewPicture(client, id, source));
  } catch (error) {
    return errorResponse(error, { userId, route: "source_picture" });
  }
}
