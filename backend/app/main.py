from __future__ import annotations

import logging
import os
import re
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
import orjson
from fastapi.responses import JSONResponse
from fastapi import Depends
from fastapi.responses import FileResponse, Response
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.responses import ok
from app.api.v1.router import api
from app.core.config import settings
from app.core.cors import StrictCORSMiddleware
from app.core.database import engine, get_db
from app.core.errors import NotFound
from app.services import file_store
from app.core.errors import AppError, fa_validation_message
from app.core.logging import log_event, setup_logging
from app.core.redis import close_redis, get_redis
from app.services import health as health_service

class FastJSON(JSONResponse):
    """orjson-backed JSON (handles datetime/UUID natively; money is already serialised as strings)."""
    def render(self, content) -> bytes:
        return orjson.dumps(content, option=orjson.OPT_NON_STR_KEYS)


setup_logging("DEBUG" if settings.APP_DEBUG else "INFO")
logger = logging.getLogger("api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    os.makedirs(os.path.join(settings.UPLOAD_DIR, "products"), exist_ok=True)
    from app.services.email_delivery import log_configuration
    log_configuration()
    log_event(logger, "startup", env=settings.APP_ENV, zarinpal=settings.zarinpal_enabled, irmarket=settings.irmarket_enabled,
              sms=settings.sms_enabled, ai=settings.ai_enabled)
    yield
    await close_redis()
    await engine.dispose()


app = FastAPI(
    title="JB-Store API", version="1.0.0", lifespan=lifespan, default_response_class=FastJSON,
    description="API مرکزی فروشگاه JB Store — وب‌سایت، پنل مدیریت و ربات‌های تلگرام/بله همگی از این API استفاده می‌کنند.",
    # The schema is a map of every endpoint: only served when explicitly enabled (API_DOCS_ENABLED=true).
    docs_url="/api/docs" if settings.API_DOCS_ENABLED else None,
    openapi_url="/api/openapi.json" if settings.API_DOCS_ENABLED else None, redoc_url=None,
)

app.add_middleware(StrictCORSMiddleware, allow_origins=settings.cors_origins)

# HSTS whenever the deployment is HTTPS-only (cookies are Secure). Not tied to APP_ENV: a host that runs the
# "development" profile behind TLS (e.g. to read OTPs from logs) must still send it.
HSTS = "max-age=63072000; includeSubDomains"
# User-uploaded files are rendered as documents of this origin when opened directly: give them no script, no
# plugins, no framing (defence in depth on top of magic-byte upload validation).
UPLOAD_CSP = "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox; frame-ancestors 'none'"


@app.middleware("http")
async def observe(request: Request, call_next):
    if request.headers.get("x-bot-approval"):
        raw = bytearray()
        async for chunk in request.stream():
            raw.extend(chunk)
            if len(raw) > 12 * 1024 * 1024:
                return JSONResponse({"ok": False, "error": {"code": "too_large", "message": "فایل بزرگ است."}}, status_code=413)
        request._body = bytes(raw)  # Replay the bounded body to FastAPI's form/JSON parser.
        request.state.bot_body = bytes(raw)
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:16]
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("unhandled", extra={"extra_data": {"rid": rid, "path": request.url.path}})
        response = JSONResponse({"ok": False, "error": {"code": "server_error", "message": "خطای داخلی سرور", "details": None}}, status_code=500)
    ms = (time.perf_counter() - start) * 1000
    response.headers["X-Request-ID"] = rid
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if settings.is_production or settings.COOKIE_SECURE:
        response.headers["Strict-Transport-Security"] = HSTS
    if request.url.path.startswith("/uploads/"):
        response.headers["Content-Security-Policy"] = UPLOAD_CSP
    if request.url.path.startswith("/api/") and request.method != "GET":
        response.headers["Cache-Control"] = "no-store"
    if not request.url.path.startswith(("/health", "/api/docs", "/api/openapi")):
        log_event(logger, "request", rid=rid, method=request.method, path=request.url.path, status=response.status_code, ms=round(ms, 1))
        try:
            minute = int(time.time() // 60)
            pipe = get_redis().pipeline()
            pipe.incr(f"metrics:req:{minute}")
            pipe.expire(f"metrics:req:{minute}", 7200)
            pipe.incrbyfloat(f"metrics:ms:{minute}", ms)
            pipe.expire(f"metrics:ms:{minute}", 7200)
            if response.status_code >= 500:
                pipe.incr(f"metrics:err:{minute}")
                pipe.expire(f"metrics:err:{minute}", 7200)
            await pipe.execute()
        except Exception:  # noqa: BLE001 — metrics must never break requests
            pass
    return response


@app.exception_handler(AppError)
async def app_error(_: Request, exc: AppError):
    return FastJSON({"ok": False, "error": {"code": exc.code, "message": exc.message, "details": exc.details}}, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    details = [{"field": ".".join(str(p) for p in e["loc"][1:]), "message": fa_validation_message(e)} for e in exc.errors()]
    return FastJSON({"ok": False, "error": {"code": "validation_error", "message": "اطلاعات ارسالی نامعتبر است.", "details": details}},
                          status_code=422)


# Starlette's own errors (unknown route 404, 405, StaticFiles 404, malformed requests...) use the same envelope as
# AppError instead of FastAPI's {"detail": ...}, so clients see one format and nothing hints at the framework.
_HTTP_ERRORS = {
    400: ("bad_request", "درخواست نامعتبر است."),
    401: ("unauthorized", "لطفاً وارد حساب کاربری شوید."),
    403: ("forbidden", "دسترسی مجاز نیست."),
    404: ("not_found", "موردی یافت نشد."),
    405: ("method_not_allowed", "این متد برای این مسیر مجاز نیست."),
    406: ("not_acceptable", "قالب درخواستی پشتیبانی نمی‌شود."),
    408: ("timeout", "زمان درخواست به پایان رسید."),
    409: ("conflict", "درخواست با وضعیت فعلی تداخل دارد."),
    413: ("payload_too_large", "حجم درخواست بیش از حد مجاز است."),
    415: ("unsupported_media_type", "نوع محتوای درخواست پشتیبانی نمی‌شود."),
    429: ("rate_limited", "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید."),
}


@app.exception_handler(StarletteHTTPException)
async def http_error(_: Request, exc: StarletteHTTPException):
    code, message = _HTTP_ERRORS.get(exc.status_code, ("server_error", "خطای داخلی سرور") if exc.status_code >= 500
                                     else ("http_error", "درخواست قابل انجام نیست."))
    headers = {k: v for k, v in (exc.headers or {}).items() if k.lower() in ("allow", "retry-after", "www-authenticate")}
    return FastJSON({"ok": False, "error": {"code": code, "message": message, "details": None}},
                    status_code=exc.status_code, headers=headers or None)


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    # Full traceback goes to the log only — never to the client.
    logger.exception("unhandled", extra={"extra_data": {"path": request.url.path, "type": exc.__class__.__name__}})
    return FastJSON({"ok": False, "error": {"code": "server_error", "message": "خطای داخلی سرور", "details": None}}, status_code=500)


@app.exception_handler(DBAPIError)
async def db_error(_: Request, exc: DBAPIError):
    logger.error("database error", extra={"extra_data": {"type": exc.__class__.__name__, "orig": str(exc.orig)[:200]}})
    if "balance_non_negative" in str(exc.orig) or "coupon_usage_cap" in str(exc.orig) or "stock_non_negative" in str(exc.orig):
        return FastJSON({"ok": False, "error": {"code": "conflict", "message": "عملیات به دلیل تداخل هم‌زمان انجام نشد. دوباره تلاش کنید."}}, status_code=409)
    return FastJSON({"ok": False, "error": {"code": "server_error", "message": "خطای داخلی سرور"}}, status_code=500)


app.include_router(api)


@app.get("/health", tags=["health"], summary="سلامت سرویس‌ها")
async def health():
    data = await health_service.check()
    return FastJSON(ok(data), status_code=200 if data["status"] == "ok" else 503)


# Only product, blog and media images are public; ticket attachments go through authorised endpoints.
PUBLIC_UPLOAD_DIRS = ("products", "blog", "media")
UPLOAD_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")
os.makedirs(os.path.join(settings.UPLOAD_DIR, "products"), exist_ok=True)
os.makedirs(os.path.join(settings.UPLOAD_DIR, "blog"), exist_ok=True)
os.makedirs(os.path.join(settings.UPLOAD_DIR, "media"), exist_ok=True)


@app.get("/uploads/{subdir}/{name}", include_in_schema=False)
async def public_upload(subdir: str, name: str, db: AsyncSession = Depends(get_db)):
    """Serve a public upload from disk, falling back to the durable copy in stored_files.

    The disk is wiped on redeploy (Render free has no persistent volume), so a file that is
    still referenced by a product must stay reachable — see app/services/file_store.py.
    """
    if subdir not in PUBLIC_UPLOAD_DIRS or not UPLOAD_NAME_RE.match(name):
        raise NotFound("فایل یافت نشد.")
    headers = {"Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff"}
    path = os.path.join(settings.UPLOAD_DIR, subdir, name)
    if os.path.isfile(path):
        return FileResponse(path, headers=headers)
    row = await file_store.fetch(db, subdir, name)
    if not row:
        raise NotFound("فایل یافت نشد.")
    return Response(content=row.data, media_type=row.mime, headers=headers)
