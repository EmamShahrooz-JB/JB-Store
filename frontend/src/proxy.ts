import { NextResponse, type NextRequest } from "next/server";

/**
 * Admin console routing.
 *  - The console is implemented under the internal segment /jb-console (src/app/jb-console).
 *  - It is ONLY reachable through the secret slug in ADMIN_PATH (runtime env, never bundled to the client):
 *      /{ADMIN_PATH}/orders  ->  rewrite  ->  /jb-console/orders
 *  - Direct requests to /jb-console are answered as a normal 404, so the internal name reveals nothing.
 *  - If ADMIN_PATH is missing/too weak the console is disabled (everything 404s).
 * The real security boundary is the backend (session + staff role + TOTP + per-permission checks);
 * the secret path only reduces exposure/scanning noise.
 */
const INTERNAL = "/jb-console";
const SLUG_RE = /^[A-Za-z0-9_-]{8,64}$/;

function notFound(req: NextRequest) {
  // Rewrite to a path that never exists so Next renders the standard not-found page with HTTP 404.
  return NextResponse.rewrite(new URL("/__jb_not_found__", req.url));
}

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const slug = process.env["ADMIN_PATH"] || "";

  if (pathname === INTERNAL || pathname.startsWith(INTERNAL + "/")) return notFound(req);

  if (slug && SLUG_RE.test(slug)) {
    const base = "/" + slug;
    if (pathname === base || pathname.startsWith(base + "/")) {
      const rest = pathname.slice(base.length) || "";
      const headers = new Headers(req.headers);
      headers.set("x-jb-admin-base", base);
      const res = NextResponse.rewrite(new URL(INTERNAL + rest + search, req.url), { request: { headers } });
      res.headers.set("X-Robots-Tag", "noindex, nofollow");
      res.headers.set("Cache-Control", "no-store");
      res.headers.set("Referrer-Policy", "no-referrer");
      return res;
    }
  }
  return NextResponse.next();
}

export const config = {
  // Skip static assets, API/upload proxies and health — only page routes need the check.
  matcher: ["/((?!_next/static|_next/image|api/|uploads/|health|favicon\\.ico|robots\\.txt).*)"],
};
