from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, current_auth, permissions_of
from app.api.responses import ok
from app.core.database import get_db
from app.models import UserActivity
from app.schemas import serializers as S
from app.services import auth as auth_service

router = APIRouter(prefix="/users", tags=["users"])


class ProfileIn(BaseModel):
    full_name: str | None = Field(default=None, max_length=120)
    email: str | None = Field(default=None, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@router.get("/me")
async def me(auth: Auth = Depends(current_auth)):
    d = S.user(auth.user, permissions_of(auth.user))
    d["mfa_passed"] = auth.session.mfa_passed
    return ok(d)


@router.patch("/me")
async def update_me(body: ProfileIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    if body.full_name is not None:
        auth.user.full_name = body.full_name.strip() or None
    if body.email is not None:
        auth.user.email = body.email.strip().lower() or None
    await db.commit()
    return ok(S.user(auth.user, permissions_of(auth.user)))


@router.get("/me/activities", summary="تاریخچه فعالیت")
async def activities(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(UserActivity).where(UserActivity.user_id == auth.user.id)
                             .order_by(UserActivity.id.desc()).limit(50))).scalars().all()
    return ok([{"action": a.action, "ip": a.ip, "user_agent": a.user_agent, "created_at": S.dt(a.created_at)} for a in rows])


@router.post("/me/link-code", summary="کد اتصال حساب به ربات تلگرام/بله")
async def link_code(auth: Auth = Depends(current_auth)):
    code = await auth_service.create_link_code(auth.user)
    return ok({"code": code, "expires_in": 600, "instruction": f"در ربات دستور /link {code} را ارسال کنید."})
