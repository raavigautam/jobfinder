import { NextResponse, type NextRequest } from "next/server";
import { auth, isAllowedSession } from "@/auth";

/**
 * `next start` reports its own listen address (e.g. localhost:8080) in
 * req.nextUrl, so behind Railway's proxy we rebuild the public origin.
 */
function publicOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (!host) return req.nextUrl.origin;
  return `${proto ?? req.nextUrl.protocol.replace(":", "")}://${host}`;
}

/**
 * Protects every page and API route (Next 16 "proxy", formerly middleware).
 * Public: /api/health, /signin, /api/auth/*, PWA assets. /api/share-target is
 * excluded here because it does its own session-or-SHARE_TOKEN check.
 */
export const proxy = auth((req) => {
  if (isAllowedSession(req.auth?.user?.email)) return NextResponse.next();

  const { pathname, search } = req.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const signInUrl = new URL("/signin", publicOrigin(req));
  if (pathname !== "/") signInUrl.searchParams.set("callbackUrl", `${pathname}${search}`);
  return NextResponse.redirect(signInUrl);
});

export const config = {
  matcher: [
    "/((?!api/health|api/auth|api/share-target|signin|_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|icons/).*)",
  ],
};
