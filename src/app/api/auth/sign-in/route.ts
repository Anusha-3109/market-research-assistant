import { accounts, checkSameOrigin, clientIp, sessionCookie } from "@/backend/server/auth";
import { errorResponse, readJson, signInSchema } from "@/backend/server/http";

/** Signs in with email and password. Wrong passwords are limited per address and email. */
export async function POST(request: Request) {
  try {
    checkSameOrigin(request);
    const body = signInSchema.parse(await readJson(request));
    const store = await accounts();
    const user = await store.signIn(body.email, body.password, clientIp(request));
    const { token, expiresAt } = await store.createSession(user.id);
    return Response.json({ user }, { headers: { "Set-Cookie": sessionCookie(request, token, expiresAt) } });
  } catch (error) {
    return errorResponse(error);
  }
}
