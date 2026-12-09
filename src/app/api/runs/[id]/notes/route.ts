import { z } from "zod";
import { noteEvent } from "@/backend/events";
import { MAX_NOTE_LENGTH, NoteError, NoteStore } from "@/backend/notes/notes";
import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUser, requireUserForChange } from "@/backend/server/auth";
import { errorResponse, readJson } from "@/backend/server/http";

/**
 * Your notes on a saved report's facts: list (GET), write or replace (PUT
 * {factId, text}) and delete (DELETE {factId}). Only the run's owner; another
 * account's run answers 404. The text is never logged or recorded in events.
 */

const factIdSchema = z.string().regex(/^F\d{1,6}$/);
const saveSchema = z.object({ factId: factIdSchema, text: z.string().max(MAX_NOTE_LENGTH * 2) }).strict();
const removeSchema = z.object({ factId: factIdSchema }).strict();
const noStore = { "Cache-Control": "no-store" };

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  let userId: string | undefined;
  try {
    const { id } = await params;
    const user = await requireUser(request);
    userId = user.id;
    const db = await getApp().db();
    await requireOwnedRun(db, id, user.id);
    return Response.json({ notes: await new NoteStore(db).list(id, user.id) }, { headers: noStore });
  } catch (error) {
    return errorResponse(error, { userId, route: "notes" });
  }
}

export async function PUT(request: Request, { params }: Ctx) {
  let userId: string | undefined;
  try {
    const { id } = await params;
    const user = await requireUserForChange(request);
    userId = user.id;
    const { factId, text } = saveSchema.parse(await readJson(request));
    const app = getApp();
    const db = await app.db();
    await requireOwnedRun(db, id, user.id);
    const note = await new NoteStore(db).save(id, user.id, factId, text);
    noteEvent(app.db(), { level: "info", event: "note.saved", message: "A note was saved", userId: user.id, detail: { runId: id } });
    return Response.json({ note }, { headers: noStore });
  } catch (error) {
    if (error instanceof NoteError) return Response.json({ error: error.message }, { status: 400 });
    return errorResponse(error, { userId, route: "notes" });
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  let userId: string | undefined;
  try {
    const { id } = await params;
    const user = await requireUserForChange(request);
    userId = user.id;
    const { factId } = removeSchema.parse(await readJson(request));
    const app = getApp();
    const db = await app.db();
    await requireOwnedRun(db, id, user.id);
    if (!(await new NoteStore(db).remove(id, user.id, factId))) return Response.json({ error: "There is no note on this fact." }, { status: 404 });
    noteEvent(app.db(), { level: "info", event: "note.deleted", message: "A note was deleted", userId: user.id, detail: { runId: id } });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error, { userId, route: "notes" });
  }
}
