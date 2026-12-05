from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, client_ip, current_auth, permissions_of
from app.api.responses import ok
from app.core.database import get_db
from app.core.errors import Conflict, Forbidden, ValidationFailed
from app.core.ratelimit import hit
from app.models import User, UserActivity, UserIdentity
from app.schemas import serializers as S
from app.services import email_verification
from app.services import auth as auth_service
from app.services.audit import activity
from app.services.notifications import notify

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
    if "email" in body.model_fields_set:
        if auth.user.totp_enabled and not auth.session.mfa_passed:
            raise Forbidden("ابتدا تأیید دومرحله‌ای را انجام دهید.", code="mfa_required")
        await email_verification.set_email(db, auth.user.id, body.email)
    if body.full_name is not None:
        auth.user.full_name = body.full_name.strip() or None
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


# ------------------------------------------------------------------ phone change (OTP on the NEW number)
class PhoneIn(BaseModel):
    phone: str = Field(min_length=10, max_length=20)


class PhoneVerifyIn(PhoneIn):
    code: str = Field(min_length=4, max_length=8)


async def _check_new_phone(db: AsyncSession, auth: Auth, raw: str) -> str:
    if auth.user.totp_enabled and not auth.session.mfa_passed:
        raise Forbidden("برای تغییر شماره ابتدا تأیید دومرحله‌ای را انجام دهید.", code="mfa_required")
    phone = auth_service.normalize_phone(raw)
    if phone == auth.user.phone:
        raise ValidationFailed("این شماره همین حالا روی حساب شماست.", code="same_phone")
    taken = (await db.execute(select(User.id).where(User.phone == phone, User.id != auth.user.id))).scalar_one_or_none()
    if taken:
        raise Conflict("این شماره به حساب دیگری متصل است. برای ادغام حساب‌ها با پشتیبانی تماس بگیرید.", code="phone_taken")
    return phone


@router.post("/me/phone/request", summary="ارسال کد تأیید به شمارهٔ جدید")
async def phone_request(body: PhoneIn, request: Request, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await hit(f"phonechange:{auth.user.id}", 5, 3600, strict=True)
    phone = await _check_new_phone(db, auth, body.phone)
    res = await auth_service.request_otp(db, phone, client_ip(request))
    return ok({"phone": phone, "ttl": res["ttl"], "sent_via": res["sent_via"]})


@router.post("/me/phone/verify", summary="تأیید کد و تغییر شمارهٔ موبایل")
async def phone_verify(body: PhoneVerifyIn, request: Request, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    phone = await _check_new_phone(db, auth, body.phone)
    await auth_service.verify_otp(phone, body.code)
    old = auth.user.phone
    auth.user.phone = phone
    # messenger identities verified the OLD number; they must re-share their contact for the new one
    for ident in (await db.execute(select(UserIdentity).where(UserIdentity.user_id == auth.user.id))).scalars().all():
        ident.phone_verified_at = None
    await activity(db, auth.user.id, "phone_changed", client_ip(request), request.headers.get("user-agent"),
                   old_tail=(old or "")[-4:], new_tail=phone[-4:])
    await notify(db, auth.user.id, "security", "تغییر شمارهٔ موبایل",
                 f"شمارهٔ موبایل حساب شما به {phone[:4]}***{phone[-4:]} تغییر کرد. اگر این کار را شما انجام نداده‌اید فوراً با پشتیبانی تماس بگیرید.",
                 "/account/security", channels=("inapp", "telegram", "bale", "email"))
    try:
        await db.commit()
    except Exception as exc:  # unique(phone) race
        await db.rollback()
        raise Conflict("این شماره به حساب دیگری متصل است.", code="phone_taken") from exc
    return ok(S.user(auth.user, permissions_of(auth.user)))
