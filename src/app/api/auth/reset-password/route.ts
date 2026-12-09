import { accounts, checkSameOrigin, sessionCookie } from "@/backend/server/auth";
import { errorResponse, readJson, resetPasswordSchema } from "@/backend/server/http";

/** Sets a new password with the link from the email, signs out every device, and signs in here. */
export async function POST(request: Request) {
  try {
    checkSameOrigin(request);
    const body = resetPasswordSchema.parse(await readJson(request));
    const store = await accounts();
    const user = await store.resetPasswordWithToken(body.token, body.password);
    const { token, expiresAt } = await store.createSession(user.id);
    return Response.json({ user }, { headers: { "Set-Cookie": sessionCookie(request, token, expiresAt) } });
  } catch (error) {
    return errorResponse(error);
  }
}
