"""Strict CORS: headers ONLY for allow-listed origins.

Starlette's CORSMiddleware adds `Access-Control-Allow-Credentials: true` (and the allow-methods/headers on a
rejected preflight) to every response that carries an Origin header, even when the origin is not allowed. That
is not exploitable on its own (Allow-Origin is never sent for a foreign origin) but it is a fragile shape. Here a
request from an unknown origin (or `Origin: null`) gets no CORS header at all, and a preflight from it is refused.

The storefront itself never needs CORS: the browser talks only to the Next.js origin, which proxies /api.
"""
from __future__ import annotations

from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

ALLOW_METHODS = ("GET", "POST", "PATCH", "PUT", "DELETE")
ALLOW_HEADERS = ("content-type", "authorization", "x-csrf-token", "idempotency-key", "accept", "accept-language")
EXPOSE_HEADERS = ("X-Request-ID",)
MAX_AGE = 600


class StrictCORSMiddleware:
    def __init__(self, app: ASGIApp, allow_origins: list[str]) -> None:
        self.app = app
        # exact, normalised matches only — no wildcards, no regex, never "null"
        self.allow = {o.strip().rstrip("/").lower() for o in allow_origins if o.strip() and o.strip() not in ("*", "null")}

    def allowed(self, origin: str) -> bool:
        return origin.rstrip("/").lower() in self.allow

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        origin = headers.get("origin")
        if not origin:
            await self.app(scope, receive, send)
            return
        ok = self.allowed(origin)

        if scope["method"] == "OPTIONS" and "access-control-request-method" in headers:
            if not ok:
                await PlainTextResponse("CORS origin not allowed", status_code=403, headers={"Vary": "Origin"})(scope, receive, send)
                return
            requested = headers["access-control-request-method"].upper()
            req_headers = {h.strip().lower() for h in headers.get("access-control-request-headers", "").split(",") if h.strip()}
            if requested not in ALLOW_METHODS or not req_headers.issubset(ALLOW_HEADERS):
                await PlainTextResponse("CORS request not allowed", status_code=403, headers={"Vary": "Origin"})(scope, receive, send)
                return
            await PlainTextResponse("", status_code=204, headers={
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Allow-Credentials": "true",
                "Access-Control-Allow-Methods": ", ".join(ALLOW_METHODS),
                "Access-Control-Allow-Headers": ", ".join(sorted(ALLOW_HEADERS)),
                "Access-Control-Max-Age": str(MAX_AGE),
                "Vary": "Origin",
            })(scope, receive, send)
            return

        async def send_wrapper(message: Message) -> None:
            if message["type"] == "http.response.start":
                h = MutableHeaders(scope=message)
                h.add_vary_header("Origin")
                if ok:
                    h["Access-Control-Allow-Origin"] = origin
                    h["Access-Control-Allow-Credentials"] = "true"
                    h["Access-Control-Expose-Headers"] = ", ".join(EXPOSE_HEADERS)
            await send(message)

        await self.app(scope, receive, send_wrapper)
