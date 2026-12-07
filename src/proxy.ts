import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends a visitor without a session cookie to the sign-in page. This is only
 * a quick first check for pages: whether the session is valid is checked by
 * every API route against the database, so a made-up cookie gets nothing.
 */
const SESSION_COOKIE = "markavi_session";
/** Pages that work without signing in. */
const OPEN_PAGES = new Set(["/sign-in", "/forgot-password", "/reset-password"]);
/** A shared report (/share/<token>): its token is checked by its own API route, never a session. */
const isSharePage = (pathname: string) => /^\/share\/[A-Za-z0-9_-]+$/.test(pathname);

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (OPEN_PAGES.has(pathname) || isSharePage(pathname) || request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/sign-in";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Pages only: not the API (it answers 401 itself) or Next's own files.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webp)$).*)"],
};
