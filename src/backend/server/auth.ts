import type { Client } from "@libsql/client";
import { Accounts, AuthError, SESSION_DAYS, type User } from "@/backend/auth/accounts";
import { RunNotFoundError } from "@/backend/agent/runner";
import { getApp } from "@/backend/server/app";

/**
 * Sign-in for the API routes: the session cookie, the signed-in user, run
 * ownership and the same-site check for requests that change something.
 */

export const SESSION_COOKIE = "markavi_session";

export async function accounts(): Promise<Accounts> {
  const app = getApp();
  return new Accounts(await app.db(), { inviteCode: app.settings().inviteCode });
}

/** The value of one cookie from the request, or null. */
export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function sessionToken(request: Request): string | null {
  return readCookie(request, SESSION_COOKIE);
}

/** The signed-in user, or a 401 "Please sign in." */
export async function requireUser(request: Request): Promise<User> {
  const user = await (await accounts()).userForSession(sessionToken(request));
  if (!user) throw new AuthError("Please sign in.", 401);
  return user;
}

/** The signed-in owner (the first account); anyone else gets a 404, as if the page did not exist. */
export async function requireOwner(request: Request): Promise<User> {
  const store = await accounts();
  const user = await store.userForSession(sessionToken(request));
  if (!user || !(await store.isOwner(user.id))) throw new AuthError("Not found.", 404);
  return user;
}

/** The signed-in owner, or null (no error): for answers that only add details for the owner. */
export async function ownerOrNull(request: Request): Promise<User | null> {
  const store = await accounts();
  const user = await store.userForSession(sessionToken(request));
  return user && (await store.isOwner(user.id)) ? user : null;
}

/**
 * Refuses a request that changes something when it comes from another
 * website (cross-site request forgery). Browsers send the Origin header on
 * such requests; it must name this app.
 */
export function checkSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) {
    // No Origin: not sent by a browser form or script on another site, unless the browser says it was.
    if (request.headers.get("sec-fetch-site") === "cross-site") throw new AuthError("This request came from another website.", 403);
    return;
  }
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AuthError("This request came from another website.", 403);
  }
  if (originHost !== host) throw new AuthError("This request came from another website.", 403);
}

/** The signed-in user for a request that changes something (same-site check first). */
export async function requireUserForChange(request: Request): Promise<User> {
  checkSameOrigin(request);
  return requireUser(request);
}

/** A run of another account answers exactly like a run that does not exist. */
export async function requireOwnedRun(db: Client, runId: string, userId: string): Promise<void> {
  const { rows } = await db.execute({ sql: `SELECT user_id FROM runs WHERE id = ?`, args: [runId] });
  if (!rows[0] || rows[0].user_id !== userId) throw new RunNotFoundError(runId);
}

/** The Set-Cookie value for a session; Secure when the app is served over https. */
export function sessionCookie(request: Request, token: string, expiresAt: Date): string {
  const secure = isHttps(request) ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}; Expires=${expiresAt.toUTCString()}${secure}`;
}

export function clearedSessionCookie(request: Request): string {
  const secure = isHttps(request) ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function isHttps(request: Request): boolean {
  return (request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "")) === "https";
}

/** The caller's address, for limiting wrong passwords. Behind a proxy, its first forwarded address. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return (forwarded?.split(",")[0] ?? request.headers.get("x-real-ip") ?? "local").trim().slice(0, 64);
}
