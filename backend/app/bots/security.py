"""Fail-closed bot staff access; no numeric-ID-only privilege escalation."""
from __future__ import annotations

import hashlib
import json
from sqlalchemy import select
from app.core.config import settings
from app.core.crypto import hmac_hash
from app.core.errors import Forbidden, Unauthorized
from app.core.redis import get_redis
from app.models import UserIdentity


def admin_ids(platform: str) -> set[str]:
    raw = settings.TG_ADMIN_IDS if platform == "telegram" else settings.BALE_ADMIN_IDS if platform == "bale" else ""
    return {s.strip() for s in raw.split(",") if s.strip().isdigit()}


async def check_identity(db, user, platform: str, external_id: str):
    if external_id not in admin_ids(platform) or not user.is_staff or not user.roles or user.status != "active":
        raise Forbidden("دسترسی مدیریت ربات مجاز نیست.")
    identity = await db.scalar(select(UserIdentity).where(UserIdentity.platform == platform,
                                                         UserIdentity.external_id == external_id,
                                                         UserIdentity.user_id == user.id))
    if not identity or not user.totp_enabled:
        raise Forbidden("ابتدا حساب کارمندی را متصل و احراز هویت دومرحله‌ای را در وب فعال کنید.")


def operation_digest(method: str, path: str, query: str, body: bytes) -> str:
    return hashlib.sha256(json.dumps([method.upper(), path, query, hashlib.sha256(body).hexdigest()], separators=(",", ":")).encode()).hexdigest()


async def check_staff_request(request, auth, db):
    sess = auth.session
    external = (sess.user_agent or "").removeprefix("bot-admin:")
    if not (sess.user_agent or "").startswith("bot-admin:") or not sess.mfa_passed:
        raise Forbidden("نشست مدیریت معتبر نیست.")
    await check_identity(db, auth.user, sess.platform, external)
    if not request.url.path.startswith("/api/v1/admin/"):
        raise Forbidden("نشست مدیریت فقط برای API مدیریت معتبر است.")
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        # A short-lived, single-use approval is bound to the exact bytes of this operation.
        proof = request.headers.get("x-bot-approval", "")
        if not proof or len(proof) > 128:
            raise Forbidden("تأیید دومرحله‌ای این عملیات لازم است.")
        expected = f"{sess.id}:" + operation_digest(request.method, request.url.path, request.url.query, getattr(request.state, "bot_body", b""))
        try:
            value = await get_redis().getdel("bot:approval:" + hmac_hash(proof))
        except Exception:
            raise Unauthorized("سرویس تأیید موقتاً در دسترس نیست.") from None
        if value != expected:
            raise Forbidden("تأیید عملیات منقضی یا نامعتبر است.")


async def consume_totp(user, code: str):
    """Reject reusing the same short-lived code for login/another operation."""
    from app.services import auth as auth_service
    from app.services.common import normalize_digits
    if not await auth_service.totp_check(user, code):
        raise Unauthorized("کد احراز هویت صحیح نیست.")
    try:
        accepted = await get_redis().set("bot:totp-used:" + hmac_hash(f"{user.id}:{normalize_digits(code).strip()}"), "1", ex=90, nx=True)
    except Exception:
        raise Unauthorized("سرویس تأیید موقتاً در دسترس نیست.") from None
    if not accepted:
        raise Unauthorized("این کد قبلاً استفاده شده است؛ کد جدید برنامهٔ احراز هویت را بفرستید.")
