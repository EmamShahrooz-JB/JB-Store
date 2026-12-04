import { NextResponse, type NextRequest } from "next/server";

/**
 * Edge-of-app request policy (Next 16 "proxy", formerly middleware). Runs before rewrites, in this order:
 *
 * 1. HTTP -> HTTPS: 308 (method-preserving) when the *visitor's* scheme was http, read from Cloudflare's
 *    `cf-visitor` (x-forwarded-proto only with HTTPS_REDIRECT_TRUST_XFP=1, see visitorScheme). Never applied on
 *    localhost / outside production builds. OPT-IN: HTTPS_REDIRECT=on — only behind an edge YOU control, after
 *    checking that https requests arrive with cf-visitor {"scheme":"https"}. On shared PaaS domains (e.g.
 *    *.go.altare.global) the inner hop reports "http" even for https visitors, which loops; there the edge rule
 *    "Always Use HTTPS" is the control and HSTS covers returning visitors.
 *    Kill-switch: HTTPS_REDIRECT=off.
 *
 * 2. Private pages (/account, /checkout, /cart, /payment/result): server-side gate. No `jb_session` cookie, or
 *    a session the backend rejects (401), -> 307 to /login?callbackUrl=<path>. The client RequireAuth guard stays
 *    as a second layer; the real boundary is still every API call (session + CSRF) on the backend.
 *
 * 3. Admin console routing.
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
const SESSION_COOKIE = "jb_session";
const PRIVATE_PREFIXES = ["/account", "/checkout", "/cart", "/payment/result"];
const PASSTHROUGH = ["/_next/", "/.well-known/"];
const BACKEND = process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000";
const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?$/i;

function notFound(req: NextRequest) {
  // Rewrite to a path that never exists so Next renders the standard not-found page with HTTP 404.
  return NextResponse.rewrite(new URL("/__jb_not_found__", req.url));
}

const isUnder = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(prefix + "/");

/**
 * Scheme the browser used to reach the edge: "http" | "https" | null (unknown -> never redirect).
 * Only `cf-visitor` is trusted by default: Cloudflare always overwrites it with the browser->edge scheme.
 * `x-forwarded-proto` is NOT trusted by default — behind a PaaS router it often describes the edge->app hop
 * (plain http even for https visitors) and Next fills it with "http" when absent, which would loop forever.
 * Opt in with HTTPS_REDIRECT_TRUST_XFP=1 only when your own proxy sets it from the real client connection.
 */
function visitorScheme(req: NextRequest): string | null {
  const cf = req.headers.get("cf-visitor");
  if (cf) {
    const m = /"scheme"\s*:\s*"(https?)"/i.exec(cf);
    if (m) return m[1].toLowerCase();
  }
  if (process.env.HTTPS_REDIRECT_TRUST_XFP === "1") {
    const xfp = req.headers.get("x-forwarded-proto");
    return xfp ? xfp.split(",")[0].trim().toLowerCase() : null;
  }
  return null;
}

/** Canonical https origin to redirect to. Uses the request host only if it is SITE_URL's host (no open redirect / cache poisoning via Host). */
function httpsTarget(req: NextRequest): string | null {
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim().toLowerCase();
  if (!host || LOCAL_HOST_RE.test(host)) return null;
  let siteHost = "";
  try {
    siteHost = process.env.SITE_URL ? new URL(process.env.SITE_URL).host.toLowerCase() : "";
  } catch { /* ignore */ }
  const extra = (process.env.HTTPS_REDIRECT_HOSTS || "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  const target = host === siteHost || extra.includes(host) ? host : siteHost;
  if (!target || LOCAL_HOST_RE.test(target)) return null;
  const { pathname, search } = req.nextUrl;
  return `https://${target}${pathname}${search}`;
}

async function sessionIsValid(token: string): Promise<boolean> {
  try {
    const r = await fetch(`${BACKEND}/api/v1/users/me`, {
      headers: { cookie: `${SESSION_COOKIE}=${token}`, accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    return r.status !== 401; // only a definite "unauthorized" logs the visitor out; outages fail open to the client guard
  } catch {
    return true;
  }
}

function toLogin(req: NextRequest, clearCookie: boolean) {
  const { pathname, search } = req.nextUrl;
  const url = new URL("/login", req.url);
  url.search = "";
  url.searchParams.set("callbackUrl", pathname + search);
  const res = NextResponse.redirect(url, 307);
  res.headers.set("Cache-Control", "no-store");
  if (clearCookie) res.cookies.delete(SESSION_COOKIE);
  return res;
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // 1) HTTP -> HTTPS
  if (process.env.NODE_ENV === "production" && process.env.HTTPS_REDIRECT === "on" && !isUnder(pathname, "/health")
      && visitorScheme(req) === "http") {
    const target = httpsTarget(req);
    if (target) {
      const res = NextResponse.redirect(target, 308);
      res.headers.set("Cache-Control", "no-store");
      return res;
    }
  }

  if (PASSTHROUGH.some((p) => pathname.startsWith(p))) return NextResponse.next();

  // 2) Private pages: server-side session gate
  if (PRIVATE_PREFIXES.some((p) => isUnder(pathname, p))) {
    const token = req.cookies.get(SESSION_COOKIE)?.value;
    if (!token) return toLogin(req, false);
    if (!(await sessionIsValid(token))) return toLogin(req, true);
    const res = NextResponse.next();
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  }

  // 3) Admin console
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
  // Page routes only. /api, /uploads and /health are deliberately NOT matched: they stream request bodies (uploads)
  // straight to the backend, and HTTPS for them is enforced by HSTS + the edge "Always Use HTTPS" rule.
  matcher: ["/((?!_next/static|_next/image|api/|uploads/|health|favicon\\.ico|robots\\.txt).*)"],
};
