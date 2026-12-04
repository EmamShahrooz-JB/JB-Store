from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CSRF_COOKIE, SESSION_COOKIE, Auth, client_ip, current_auth, permissions_of
from app.api.responses import ok
from app.core.config import settings
from app.core.crypto import random_token
from app.core.database import get_db
from app.models import UserSession
from app.schemas import serializers as S
from app.services import auth as auth_service
from app.services import loyalty, wallet
from app.services.audit import activity
from app.services.common import utcnow

router = APIRouter(prefix="/auth", tags=["auth"])


class OtpRequest(BaseModel):
    phone: str = Field(min_length=10, max_length=20)


class OtpVerify(BaseModel):
    phone: str = Field(min_length=10, max_length=20)
    code: str = Field(min_length=4, max_length=8)
    referral_code: str | None = Field(default=None, max_length=24)


class CodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=8)


def _cookie_secure(request: Request) -> bool:
    # Secure whenever the deployment says so OR the browser reached us over HTTPS (edge sets X-Forwarded-Proto),
    # so a mis-set COOKIE_SECURE=false can never leak the session over plain HTTP on a TLS site.
    return settings.COOKIE_SECURE or request.url.scheme == "https" or \
        request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower() == "https"


def _set_cookies(request: Request, response: Response, token: str) -> None:
    max_age = settings.SESSION_TTL_HOURS * 3600
    secure = _cookie_secure(request)
    # session: HttpOnly (no JS access), SameSite=Lax (not sent on cross-site POST/iframes), Secure on HTTPS.
    response.set_cookie(SESSION_COOKIE, token, max_age=max_age, httponly=True, secure=secure, samesite="lax", path="/")
    # CSRF double-submit token: must stay readable by our own JS (it is echoed in X-CSRF-Token), so not HttpOnly.
    response.set_cookie(CSRF_COOKIE, random_token(24), max_age=max_age, httponly=False, secure=secure, samesite="lax", path="/")


def _clear_cookies(request: Request, response: Response) -> None:
    secure = _cookie_secure(request)
    response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, secure=secure, samesite="lax")
    response.delete_cookie(CSRF_COOKIE, path="/", httponly=False, secure=secure, samesite="lax")


@router.post("/otp/request", summary="ارسال کد یکبار مصرف")
async def otp_request(body: OtpRequest, request: Request, db: AsyncSession = Depends(get_db)):
    return ok(await auth_service.request_otp(db, body.phone, client_ip(request)))


@router.post("/otp/verify", summary="ورود/ثبت‌نام با کد یکبار مصرف")
async def otp_verify(body: OtpVerify, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    phone = await auth_service.verify_otp(body.phone, body.code)
    ref = body.referral_code or request.cookies.get("jb_ref")
    user, created = await auth_service.get_or_create_user_by_phone(db, phone, ref)
    await wallet.ensure_wallet(db, user.id)
    await loyalty.get_account(db, user.id)
    token = await auth_service.create_session(db, user, ip=client_ip(request), user_agent=request.headers.get("user-agent"))
    await db.commit()
    _set_cookies(request, response, token)
    mfa_required = user.is_staff and user.totp_enabled
    return ok({"user": S.user(user, permissions_of(user)), "created": created, "mfa_required": mfa_required})


@router.post("/logout")
async def logout(request: Request, response: Response, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    auth.session.revoked_at = utcnow()
    await activity(db, auth.user.id, "logout", client_ip(request), request.headers.get("user-agent"))
    await db.commit()
    _clear_cookies(request, response)
    return ok()


@router.get("/sessions", summary="نشست‌ها و دستگاه‌های فعال")
async def sessions(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(UserSession).where(UserSession.user_id == auth.user.id, UserSession.revoked_at.is_(None),
                                                       UserSession.expires_at > utcnow()).order_by(UserSession.id.desc()))).scalars().all()
    return ok([{"id": s.id, "kind": s.kind, "platform": s.platform, "ip": s.ip, "user_agent": s.user_agent,
                "created_at": S.dt(s.created_at), "last_seen_at": S.dt(s.last_seen_at), "current": s.id == auth.session.id} for s in rows])


@router.delete("/sessions/{session_id}")
async def revoke(session_id: int, request: Request, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await auth_service.revoke_session(db, session_id, auth.user.id)
    await activity(db, auth.user.id, "session_revoked", client_ip(request), request.headers.get("user-agent"), session_id=session_id)
    await db.commit()
    return ok()


@router.post("/mfa/setup", summary="شروع فعال‌سازی TOTP (کارکنان)")
async def mfa_setup(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    data = await auth_service.totp_setup(db, auth.user)
    await db.commit()
    return ok(data)


@router.post("/mfa/enable")
async def mfa_enable(body: CodeIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await auth_service.totp_enable(db, auth.user, auth.session, body.code)
    await activity(db, auth.user.id, "mfa_enabled")
    await db.commit()
    return ok()


@router.post("/mfa/verify")
async def mfa_verify(body: CodeIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await auth_service.totp_verify_session(db, auth.user, auth.session, body.code)
    await db.commit()
    return ok()
