import type { Decision } from "@/backend/agent/runner";
import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUserForChange } from "@/backend/server/auth";
import { decisionSchema, errorResponse, readJson } from "@/backend/server/http";

/** Continues a paused run with your decision (review or approval to save). 202; 409 if it is not paused. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUserForChange(request);
    await requireOwnedRun(await getApp().db(), id, user.id);
    const raw = decisionSchema.parse(await readJson(request));
    const { runner } = getApp();
    const view = await runner.view(id);
    await runner.resumeInBackground(id, toDecision(raw, view.mode));
    return Response.json({ ok: true }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}

/** The same shapes for both modes on the wire; the workflows expect slightly different ones. */
function toDecision(raw: ReturnType<typeof decisionSchema.parse>, mode: "market" | "deep_dive"): Decision {
  if ("save" in raw) return raw;
  if (mode === "market") {
    return {
      action: raw.action,
      remove: (raw.remove ?? []).map(String),
      add: (raw.add ?? []).map((a) => (typeof a === "string" ? { name: a, website: null } : { name: a.name, website: a.website ?? null })),
    };
  }
  return {
    action: raw.action,
    remove: (raw.remove ?? []).map(Number).filter((n) => Number.isInteger(n)),
    relabel: raw.relabel ?? [],
    add: (raw.add ?? []).map((a) => (typeof a === "string" ? a : a.name)),
  };
}
