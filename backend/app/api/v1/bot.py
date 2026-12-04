"""Internal endpoints used by the Telegram/Bale bot workers (authenticated by BOT_INTERNAL_TOKEN).
Bots never hold business logic: they obtain a per-user session here and then call the regular API."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import bot_client
from app.api.responses import ok
from app.core.database import get_db
from app.services import auth as auth_service
from app.services import loyalty, wallet

router = APIRouter(prefix="/bot", tags=["bot (internal)"])


class SessionIn(BaseModel):
    external_id: str = Field(min_length=1, max_length=64, pattern=r"^-?\d+$")
    chat_id: str | None = Field(default=None, max_length=64)
    username: str | None = Field(default=None, max_length=64)
    display_name: str | None = Field(default=None, max_length=128)


class LinkIn(BaseModel):
    external_id: str = Field(min_length=1, max_length=64)
    code: str = Field(min_length=6, max_length=12)


class ContactIn(BaseModel):
    external_id: str = Field(min_length=1, max_length=64)
    phone: str = Field(min_length=10, max_length=20)


@router.post("/session")
async def session(body: SessionIn, platform: str = Depends(bot_client), db: AsyncSession = Depends(get_db)):
    user = await auth_service.bot_identity_user(db, platform, body.external_id, body.username, body.display_name, body.chat_id)
    await wallet.ensure_wallet(db, user.id)
    await loyalty.get_account(db, user.id)
    token = await auth_service.create_session(db, user, kind="bot", platform=platform)
    await db.commit()
    return ok({"token": token, "user_id": user.id, "has_phone": bool(user.phone)})


@router.post("/link", summary="اتصال حساب پیام‌رسان به حساب وب با کد یکبار مصرف")
async def link(body: LinkIn, platform: str = Depends(bot_client), db: AsyncSession = Depends(get_db)):
    user = await auth_service.consume_link_code(db, platform, body.external_id, body.code)
    await db.commit()
    return ok({"user_id": user.id, "phone_tail": user.phone[-4:] if user.phone else None})


@router.post("/contact", summary="تأیید شماره با Contact ارسالی خود کاربر")
async def contact(body: ContactIn, platform: str = Depends(bot_client), db: AsyncSession = Depends(get_db)):
    user = await auth_service.verify_contact(db, platform, body.external_id, body.phone)
    await db.commit()
    return ok({"user_id": user.id, "phone_tail": user.phone[-4:] if user.phone else None})


class AdminLoginIn(BaseModel):
    external_id: str = Field(pattern=r"^\d+$", max_length=64)
    code: str = Field(min_length=6, max_length=8)


@router.post("/admin/login")
async def admin_login(body: AdminLoginIn, platform: str = Depends(bot_client), db: AsyncSession = Depends(get_db)):
    from datetime import timedelta
    from sqlalchemy import select
    from app.bots.security import check_identity, consume_totp
    from app.core.errors import Unauthorized
    from app.services.common import utcnow
    from app.models import UserIdentity, User, UserSession
    from app.core.crypto import hmac_hash
    ident = await db.scalar(select(UserIdentity).where(UserIdentity.platform == platform, UserIdentity.external_id == body.external_id))
    if not ident:
        raise Unauthorized("ابتدا حساب کارمندی خود را متصل کنید.")
    user = await db.get(User, ident.user_id)
    await check_identity(db, user, platform, body.external_id)
    await consume_totp(user, body.code)
    token = await auth_service.create_session(db, user, kind="bot_admin", platform=platform, user_agent=f"bot-admin:{body.external_id}")
    sess = await db.scalar(select(UserSession).where(UserSession.token_hash == hmac_hash(token)))
    sess.mfa_passed = True
    sess.expires_at = utcnow() + timedelta(minutes=5)
    from app.services.audit import audit
    await audit(db, user.id, "bot_admin_login", "user", user.id, None, {"platform": platform}, None, "bot-runtime")
    await db.commit()
    return ok({"token": token, "expires_in": 300})


class ApprovalIn(BaseModel):
    token: str = Field(min_length=20, max_length=128)
    code: str = Field(min_length=6, max_length=8)
    digest: str = Field(pattern=r"^[a-f0-9]{64}$")


@router.post("/admin/approve")
async def admin_approve(body: ApprovalIn, platform: str = Depends(bot_client), db: AsyncSession = Depends(get_db)):
    from app.bots.security import check_identity, consume_totp
    from app.core.crypto import random_token, hmac_hash
    from app.core.errors import Unauthorized
    from app.core.redis import get_redis
    resolved = await auth_service.resolve_session(db, body.token)
    if not resolved:
        raise Unauthorized("نشست مدیریت منقضی شده است؛ /admin را بزنید.")
    sess, user = resolved
    if sess.kind != "bot_admin" or sess.platform != platform or not (sess.user_agent or "").startswith("bot-admin:"):
        raise Unauthorized("نشست نامعتبر است.")
    await check_identity(db, user, platform, sess.user_agent.removeprefix("bot-admin:"))
    await consume_totp(user, body.code)
    proof = random_token(32)
    await get_redis().set("bot:approval:" + hmac_hash(proof), f"{sess.id}:{body.digest}", ex=60)
    return ok({"proof": proof})


class SchemaIn(BaseModel):
    token: str = Field(min_length=20, max_length=128)


@router.post("/admin/schema")
async def admin_schema(body: SchemaIn, request: Request, platform: str = Depends(bot_client), db: AsyncSession = Depends(get_db)):
    # Uses an authenticated staff session; no public OpenAPI exposure.
    from app.bots.security import check_identity, consume_totp
    from app.core.errors import Unauthorized
    resolved = await auth_service.resolve_session(db, body.token)
    if not resolved:
        raise Unauthorized("نشست مدیریت منقضی شده است.")
    sess, user = resolved
    if sess.kind != "bot_admin" or sess.platform != platform or not sess.mfa_passed:
        raise Unauthorized("نشست معتبر نیست.")
    await check_identity(db, user, platform, (sess.user_agent or "").removeprefix("bot-admin:"))
    schema = request.app.openapi()
    return ok({"paths": {p: ops for p, ops in schema["paths"].items() if p.startswith("/api/v1/admin/")}, "components": schema.get("components", {})})


class LogoutIn(BaseModel):
    external_id: str = Field(pattern=r"^\d+$", max_length=64)


@router.post("/logout")
async def logout(body: LogoutIn, platform: str = Depends(bot_client), db: AsyncSession = Depends(get_db)):
    from sqlalchemy import select, update
    from app.models import UserIdentity, UserSession
    from app.services.common import utcnow
    ident = await db.scalar(select(UserIdentity).where(UserIdentity.platform == platform, UserIdentity.external_id == body.external_id))
    if ident:
        await db.execute(update(UserSession).where(UserSession.user_id == ident.user_id, UserSession.platform == platform,
                         UserSession.kind.in_(("bot", "bot_admin")), UserSession.revoked_at.is_(None)).values(revoked_at=utcnow()))
        await db.commit()
    return ok()
