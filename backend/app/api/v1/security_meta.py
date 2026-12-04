"""Security plumbing: CSP violation reports (report-uri + Reporting API) and RFC 9116 security.txt."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Request
from fastapi.responses import PlainTextResponse, Response

from app.api.deps import client_ip
from app.core.config import settings
from app.core.errors import AppError
from app.core.ratelimit import hit

router = APIRouter(tags=["security"])
logger = logging.getLogger("csp")

MAX_REPORT_BYTES = 16 * 1024
_KEEP = ("document-uri", "documentURL", "url", "violated-directive", "effective-directive", "effectiveDirective",
         "blocked-uri", "blockedURL", "source-file", "sourceFile", "line-number", "lineNumber", "disposition",
         "status-code", "statusCode")


def _clip(v):
    return v[:300] if isinstance(v, str) else v


@router.post("/csp-report", include_in_schema=False, status_code=204)
async def csp_report(request: Request):
    """Accepts both `application/csp-report` (report-uri) and `application/reports+json` (report-to).
    Anonymous by design (browsers send no credentials/CSRF header); size-capped and rate-limited per IP."""
    try:
        await hit(f"csp:{client_ip(request)}", 60, 60)
    except AppError:
        return Response(status_code=204)  # silently drop floods
    body = await request.body()
    if not body or len(body) > MAX_REPORT_BYTES:
        return Response(status_code=204)
    try:
        data = json.loads(body)
    except ValueError:
        return Response(status_code=204)
    items = data if isinstance(data, list) else [data]
    for item in items[:20]:
        if not isinstance(item, dict):
            continue
        report = item.get("csp-report") or item.get("body") or {}
        if not isinstance(report, dict):
            continue
        logger.warning("csp_violation", extra={"extra_data": {k: _clip(report.get(k)) for k in _KEEP if report.get(k) is not None}})
    return Response(status_code=204)


def security_txt_body() -> str:
    site = settings.SITE_URL.rstrip("/")
    contacts = [c.strip() for c in settings.SECURITY_CONTACT.split(",") if c.strip()] or [f"{site}/contact"]
    # RFC 9116: Expires is mandatory and should be < 1 year away; computed so it never goes stale.
    expires = (datetime.now(timezone.utc) + timedelta(days=180)).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    lines = [f"Contact: {c}" for c in contacts]
    lines += [f"Expires: {expires}", "Preferred-Languages: fa, en", f"Canonical: {site}/.well-known/security.txt",
              f"Policy: {site}/security-policy"]
    return "\n".join(lines) + "\n"


@router.get("/security.txt", include_in_schema=False)
async def security_txt():
    return PlainTextResponse(security_txt_body(), headers={"Cache-Control": "public, max-age=3600"})
