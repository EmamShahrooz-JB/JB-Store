from __future__ import annotations

from dataclasses import dataclass

from fastapi import Depends, Header, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.crypto import constant_eq
from app.core.database import get_db
from app.core.errors import Forbidden, Unauthorized
from app.models import User, UserSession
from app.services import auth as auth_service

SESSION_COOKIE = "jb_session"
CSRF_COOKIE = "jb_csrf"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def client_ip(request: Request) -> str:
    if settings.CLIENT_IP_HEADER:
        edge = request.headers.get(settings.CLIENT_IP_HEADER, "").strip()
        if edge:
            return edge[:64]
    if settings.TRUSTED_PROXY_COUNT > 0:
        real = request.headers.get("x-real-ip")
        if real:
            return real.strip()[:64]
        fwd = request.headers.get("x-forwarded-for")
        if fwd:
            parts = [p.strip() for p in fwd.split(",")]
            return parts[-settings.TRUSTED_PROXY_COUNT][:64] if len(parts) >= settings.TRUSTED_PROXY_COUNT else parts[0][:64]
    return request.client.host if request.client else "unknown"


@dataclass
class Auth:
    user: User
    session: UserSession
    via_cookie: bool

    @property
    def channel(self) -> str:
        return self.session.platform or "web"


async def optional_auth(request: Request, db: AsyncSession = Depends(get_db)) -> Auth | None:
    token, via_cookie = None, False
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        token = header[7:].strip()
    elif request.cookies.get(SESSION_COOKIE):
        token, via_cookie = request.cookies[SESSION_COOKIE], True
    if not token:
        return None
    resolved = await auth_service.resolve_session(db, token)
    if not resolved:
        return None
    sess, user = resolved
    if sess.kind == "bot_admin" and not request.url.path.startswith("/api/v1/admin/"):
        raise Forbidden("نشست مدیریت ربات برای این مسیر معتبر نیست.")
    if via_cookie and request.method not in SAFE_METHODS:
        sent = request.headers.get("x-csrf-token", "")
        cookie = request.cookies.get(CSRF_COOKIE, "")
        if not sent or not cookie or not constant_eq(sent, cookie):
            raise Forbidden("درخواست نامعتبر (CSRF).", code="csrf_failed")
    return Auth(user=user, session=sess, via_cookie=via_cookie)


async def current_auth(auth: Auth | None = Depends(optional_auth)) -> Auth:
    if auth is None:
        raise Unauthorized("لطفاً وارد حساب کاربری شوید.")
    return auth


async def current_user(auth: Auth = Depends(current_auth)) -> User:
    return auth.user


def permissions_of(user: User) -> set[str]:
    return {p.code for r in user.roles for p in r.permissions}


def require_staff(mfa: bool = True):
    async def dep(request: Request, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)) -> Auth:
        if not auth.user.is_staff or not auth.user.roles:
            raise Forbidden("دسترسی غیرمجاز.")
        if auth.session.kind == "bot_admin":
            from app.bots.security import check_staff_request
            await check_staff_request(request, auth, db)
        elif auth.session.kind != "web":
            raise Forbidden("نشست مدیریت معتبر نیست.")
        if mfa and settings.ADMIN_REQUIRE_MFA:
            if not auth.user.totp_enabled:
                raise Forbidden("ابتدا احراز هویت دومرحله‌ای را فعال کنید.", code="mfa_setup_required")
            if not auth.session.mfa_passed:
                raise Forbidden("کد احراز هویت دومرحله‌ای را وارد کنید.", code="mfa_required")
        return auth
    return dep


def require_perm(*perms: str):
    staff_dep = require_staff()

    async def dep(auth: Auth = Depends(staff_dep)) -> Auth:
        have = permissions_of(auth.user)
        if not all(p in have for p in perms):
            raise Forbidden("شما به این بخش دسترسی ندارید.", code="permission_denied")
        return auth
    return dep


def require_any_perm(*perms: str):
    """At least one of the permissions (e.g. bulk exports: orders.manage OR finance.view)."""
    staff_dep = require_staff()

    async def dep(auth: Auth = Depends(staff_dep)) -> Auth:
        if not set(perms) & permissions_of(auth.user):
            raise Forbidden("شما به این بخش دسترسی ندارید.", code="permission_denied")
        return auth
    return dep


async def bot_client(x_bot_token: str = Header(default="", alias="X-Bot-Token"),
                     x_bot_platform: str = Header(default="", alias="X-Bot-Platform")) -> str:
    if not settings.BOT_INTERNAL_TOKEN or not constant_eq(x_bot_token, settings.BOT_INTERNAL_TOKEN):
        raise Unauthorized("invalid bot credentials")
    if x_bot_platform not in ("telegram", "bale"):
        raise Unauthorized("invalid bot platform")
    return x_bot_platform
