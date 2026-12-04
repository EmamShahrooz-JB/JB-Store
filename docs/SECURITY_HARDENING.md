# Security hardening — headers, CORS, errors, auth gate

What the app enforces itself (works on any domain) and what belongs on the edge (Cloudflare, only on a zone you own).

## App-level (in this repo)

| Concern | Where | Behaviour |
|---|---|---|
| HTTP → HTTPS | `frontend/src/proxy.ts` | 308 when the visitor scheme is http (`cf-visitor`, then `x-forwarded-proto`). Production builds only, never for localhost. Target host = request host only if it equals `SITE_URL` host (or is in `HTTPS_REDIRECT_HOSTS`), else `SITE_URL` host. Kill-switch `HTTPS_REDIRECT=off`. |
| HSTS | `next.config.ts` (pages), `backend/app/main.py` (API, when `COOKIE_SECURE` or production) | `max-age=63072000; includeSubDomains` — no `preload`. |
| CSP | `next.config.ts` | `CSP_MODE=report-only` (default) or `enforce` — **build-time**, needs redeploy. Reports → `POST /api/v1/csp-report` (logged as `csp_violation`). |
| Clickjacking | `next.config.ts` | `X-Frame-Options: SAMEORIGIN` + `frame-ancestors 'self'` on all documents; API keeps `DENY`. |
| Private pages | `frontend/src/proxy.ts` | `/account/*`, `/checkout/*`, `/cart`, `/payment/result`: no `jb_session` or backend says 401 → 307 `/login?callbackUrl=…`. |
| CORS | `backend/app/core/cors.py` | Only exact origins in `CORS_ORIGINS` get `Allow-Origin` + `Allow-Credentials`; others get **no** CORS header; foreign preflight → 403. |
| Error envelope | `backend/app/main.py` | All errors (404/405/500, validation, DB) → `{"ok":false,"error":{"code","message","details"}}`; tracebacks only in logs. |
| API docs | `API_DOCS_ENABLED` (default false) | `/api/docs`, `/api/openapi.json` → 404 unless enabled. |
| Cookies | `backend/app/api/v1/auth.py` | `jb_session`: HttpOnly, SameSite=Lax, Secure (when `COOKIE_SECURE` or request is https). `jb_csrf` is intentionally readable by JS (double-submit). |
| Uploads | `backend/app/main.py` | `/uploads/*` served with a sandboxing CSP (no script) on top of magic-byte validation. |
| security.txt | `GET /.well-known/security.txt` → backend | RFC 9116, `Expires` always +180 days. Contact from `SECURITY_CONTACT` (comma-separated `mailto:`/`https:`). |
| Client IP | `CLIENT_IP_HEADER` | Behind Cloudflare set `CLIENT_IP_HEADER=cf-connecting-ip` so per-IP limits can't be dodged with a spoofed `X-Forwarded-For`. |

## CSP rollout

1. Deploy with the default (Report-Only). Watch `altr logs JB-Store --since 24h --grep csp_violation` for 7 days, browsing every page type (home, product, blog with video, checkout → gateway → result, admin console).
2. Allow-list anything legitimate in `next.config.ts`, redeploy.
3. Set `CSP_MODE=enforce` in the app env (redeploys). Keep reporting on.

## HSTS preload — only on a domain you own

`preload` hard-codes the domain (and **all** subdomains) into browsers: every subdomain must serve valid HTTPS forever, and removal takes months. Never on a shared parent domain such as `go.altare.global`. Checklist for your own domain: all subdomains HTTPS → `max-age=63072000; includeSubDomains` live for weeks without issues → add `; preload` → submit at hstspreload.org.

## Cloudflare (own zone)

SSL/TLS → **Full (strict)**; Edge Certificates → **Always Use HTTPS** on, **Minimum TLS 1.2**, **Automatic HTTPS Rewrites** on. Rate-limiting rules for `/api/v1/auth/otp/request`, `/api/v1/auth/otp/verify`, `/api/v1/auth/mfa*`, `/login`. The app has its own limits too (`backend/app/services/auth.py`).
