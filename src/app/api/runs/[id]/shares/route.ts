import { z } from "zod";
import { noteEvent } from "@/backend/events";
import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUser, requireUserForChange } from "@/backend/server/auth";
import { errorResponse, readJson } from "@/backend/server/http";
import { ShareError, ShareStore } from "@/backend/share/shares";

/**
 * Your read-only share links of a saved report: list (GET), make (POST
 * {days}) and turn off (DELETE {id}). Only the run's owner; another account's
 * run answers 404. The token is returned once, when the link is made, and is
 * never logged or recorded.
 */

const createSchema = z.object({ days: z.number().int() }).strict();
const revokeSchema = z.object({ id: z.string().min(1).max(64) }).strict();

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  let userId: string | undefined;
  try {
    const { id } = await params;
    const user = await requireUser(request);
    userId = user.id;
    const db = await getApp().db();
    await requireOwnedRun(db, id, user.id);
    return Response.json({ links: await new ShareStore(db).list(id, user.id) });
  } catch (error) {
    return errorResponse(error, { userId, route: "shares" });
  }
}

export async function POST(request: Request, { params }: Ctx) {
  let userId: string | undefined;
  try {
    const { id } = await params;
    const user = await requireUserForChange(request);
    userId = user.id;
    const { days } = createSchema.parse(await readJson(request));
    const app = getApp();
    const db = await app.db();
    await requireOwnedRun(db, id, user.id);
    const { token, link } = await new ShareStore(db).create(id, user.id, days);
    noteEvent(app.db(), { level: "info", event: "share.created", message: "A share link was made", userId: user.id, detail: { runId: id, days } });
    return Response.json({ token, link }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ShareError) return Response.json({ error: error.message }, { status: 400 });
    return errorResponse(error, { userId, route: "shares" });
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  let userId: string | undefined;
  try {
    const { id } = await params;
    const user = await requireUserForChange(request);
    userId = user.id;
    const body = revokeSchema.parse(await readJson(request));
    const app = getApp();
    const db = await app.db();
    await requireOwnedRun(db, id, user.id);
    if (!(await new ShareStore(db).revoke(id, user.id, body.id))) return Response.json({ error: "This link does not exist or is already off." }, { status: 404 });
    noteEvent(app.db(), { level: "info", event: "share.revoked", message: "A share link was turned off", userId: user.id, detail: { runId: id } });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error, { userId, route: "shares" });
  }
}
