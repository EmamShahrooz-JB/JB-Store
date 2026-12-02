"""Internal endpoints used by the Telegram/Bale bot workers (authenticated by BOT_INTERNAL_TOKEN).
Bots never hold business logic: they obtain a per-user session here and then call the regular API."""
from __future__ import annotations

from fastapi import APIRouter, Depends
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
