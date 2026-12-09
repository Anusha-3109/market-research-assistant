import { accounts, checkSameOrigin, sessionCookie } from "@/backend/server/auth";
import { errorResponse, readJson, signUpSchema } from "@/backend/server/http";

/** Creates an account (an invite code is needed, except for the very first account) and signs in. */
export async function POST(request: Request) {
  try {
    checkSameOrigin(request);
    const body = signUpSchema.parse(await readJson(request));
    const store = await accounts();
    const user = await store.signUp(body.email, body.password, body.inviteCode);
    const { token, expiresAt } = await store.createSession(user.id);
    return Response.json({ user }, { status: 201, headers: { "Set-Cookie": sessionCookie(request, token, expiresAt) } });
  } catch (error) {
    return errorResponse(error);
  }
}
