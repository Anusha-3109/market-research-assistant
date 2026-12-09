import { z } from "zod";
import { accounts, checkSameOrigin, clearedSessionCookie, requireUser, sessionToken } from "@/backend/server/auth";
import { errorResponse, readJson } from "@/backend/server/http";

/** Signs out this device, or with {"everywhere": true} every device. */
export async function POST(request: Request) {
  try {
    checkSameOrigin(request);
    const { everywhere } = z.object({ everywhere: z.boolean().optional() }).strict().parse(await readJson(request));
    const store = await accounts();
    const token = sessionToken(request);
    if (everywhere) await store.signOutEverywhere((await requireUser(request)).id);
    else if (token) await store.signOut(token);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": clearedSessionCookie(request) } });
  } catch (error) {
    return errorResponse(error);
  }
}
