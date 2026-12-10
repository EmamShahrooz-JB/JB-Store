"""Authentication: phone + OTP, revocable server-side sessions, TOTP MFA for staff, messenger identity linking."""
from __future__ import annotations

import logging
import re
from datetime import timedelta

import pyotp
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.crypto import constant_eq, decrypt, encrypt, hmac_hash, random_code, random_digits, random_token
from app.core.errors import AppError, Conflict, FeatureDisabled, Forbidden, Unauthorized, ValidationFailed
from app.core.ratelimit import hit
from app.core.redis import get_redis
from app.models import Affiliate, Order, Ticket, User, UserIdentity, UserSession, Wallet
from app.services import messenger, sms
from app.services.audit import activity
from app.services.common import normalize_digits, utcnow

logger = logging.getLogger("auth")
PHONE_RE = re.compile(r"^09\d{9}$")


def normalize_phone(raw: str) -> str:
    p = re.sub(r"[\s\-()]", "", normalize_digits(raw or ""))
    if p.startswith("+98"):
        p = "0" + p[3:]
    elif p.startswith("0098"):
        p = "0" + p[4:]
    elif p.startswith("98") and len(p) == 12:
        p = "0" + p[2:]
    elif p.startswith("9") and len(p) == 10:
        p = "0" + p
    if not PHONE_RE.match(p):
        raise ValidationFailed("شماره موبایل معتبر نیست.", code="invalid_phone")
    return p


# ------------------------------------------------------------------ OTP
async def request_otp(db: AsyncSession, phone: str, ip: str) -> dict:
    phone = normalize_phone(phone)
    await hit(f"otp:phone:{phone}", 1, 60, strict=True)
    await hit(f"otp:phone-h:{phone}", 6, 3600, strict=True)
    await hit(f"otp:ip:{ip}", 20, 3600, strict=True)
    code = random_digits(6)
    redis = get_redis()
    await redis.set(f"otp:{phone}", hmac_hash(f"{phone}:{code}"), ex=settings.OTP_TTL_SECONDS)
    await redis.delete(f"otp-attempts:{phone}")
    channel = None
    sms_error: sms.SmsError | None = None
    if settings.sms_enabled:
        try:
            await sms.send_otp(phone, code)
            channel = "sms"
        except sms.SmsUncertain:
            # The request reached the provider but no answer came back: the SMS may already be delivered (and
            # charged). Keep the code valid and do NOT resend automatically; the 60s cooldown still applies.
            channel = "sms"
        except sms.SmsError as exc:
            sms_error = exc
    if channel is None:
        channel = await _otp_via_messenger(db, phone, code)
    if channel is None:
        if sms_error is not None:
            await redis.delete(f"otp:{phone}")
            if sms_error.kind in ("config", "transient", "content"):
                # provider-side problem, not the user's fault: release the per-phone cooldown
                await redis.delete(f"rl:otp:phone:{phone}")
            if sms_error.kind == "recipient":
                raise ValidationFailed(sms_error.user_message, code="sms_recipient_rejected")
            raise AppError(sms_error.user_message, code="sms_send_failed", status_code=502)
        if settings.APP_ENV == "development":
            # No SMS provider in dev: print the code once so a human can sign in (documented in
            # .env.example / DEPLOY_* as the "DEV OTP" line). Development only — production and
            # staging reach the FeatureDisabled branch below instead, and tests inject their own
            # code, so nothing is logged there either.
            logger.info("DEV OTP (development only, never sent): phone=%s code=%s", phone, code)
            channel = "dev_log"
        elif settings.APP_ENV == "test":
            channel = "dev_log"
        else:
            await redis.delete(f"otp:{phone}")
            raise FeatureDisabled("ارسال پیامک فعال نیست. لطفاً از طریق ربات تلگرام یا بله وارد شوید یا شماره خود را در ربات تأیید کنید.",
                                  code="sms_disabled")
    return {"sent_via": channel, "ttl": settings.OTP_TTL_SECONDS}


async def _otp_via_messenger(db: AsyncSession, phone: str, code: str) -> str | None:
    """Deliver the code to a messenger chat that has already verified this phone number."""
    user = (await db.execute(select(User).where(User.phone == phone))).scalar_one_or_none()
    if not user:
        return None
    idents = (await db.execute(select(UserIdentity).where(
        UserIdentity.user_id == user.id, UserIdentity.phone_verified_at.is_not(None), UserIdentity.chat_id.is_not(None)))).scalars().all()
    for ident in idents:
        try:
            await messenger.send_message(ident.platform, ident.chat_id,
                                         f"کد ورود شما به JB Store: {code}\nاین کد را در اختیار دیگران قرار ندهید.")
            return ident.platform
        except Exception:  # noqa: BLE001
            logger.warning("otp via messenger failed", extra={"extra_data": {"platform": ident.platform}})
    return None


async def verify_otp(phone: str, code: str) -> str:
    phone = normalize_phone(phone)
    code = normalize_digits(code or "").strip()
    redis = get_redis()
    attempts = await redis.incr(f"otp-attempts:{phone}")
    await redis.expire(f"otp-attempts:{phone}", settings.OTP_TTL_SECONDS)
    if attempts > settings.OTP_MAX_ATTEMPTS:
        await redis.delete(f"otp:{phone}")
        raise Unauthorized("تعداد تلاش‌ها بیش از حد مجاز است. کد جدید دریافت کنید.", code="otp_locked")
    stored = await redis.get(f"otp:{phone}")
    if not stored or not constant_eq(stored, hmac_hash(f"{phone}:{code}")):
        raise Unauthorized("کد وارد شده صحیح نیست یا منقضی شده است.", code="otp_invalid")
    await redis.delete(f"otp:{phone}", f"otp-attempts:{phone}")
    return phone


# ------------------------------------------------------------------ users & sessions
async def get_or_create_user_by_phone(db: AsyncSession, phone: str, referral_code: str | None = None) -> tuple[User, bool]:
    user = (await db.execute(select(User).where(User.phone == phone))).scalar_one_or_none()
    if user:
        return user, False
    user = User(phone=phone, status="active", roles=[], identities=[])
    if referral_code:
        aff = (await db.execute(select(Affiliate).where(Affiliate.code == referral_code.strip().upper(), Affiliate.status == "active"))).scalar_one_or_none()
        if aff:
            user.referred_by_affiliate_id = aff.id
    db.add(user)
    await db.flush()
    return user, True


async def create_session(db: AsyncSession, user: User, *, kind: str = "web", platform: str | None = None,
                         ip: str | None = None, user_agent: str | None = None) -> str:
    if user.status != "active":
        raise Forbidden("حساب کاربری شما مسدود است." + (f" دلیل: {user.blocked_reason}" if user.blocked_reason else ""), code="account_blocked")
    raw = random_token(32)
    ttl = settings.BOT_SESSION_TTL_HOURS if kind == "bot" else settings.SESSION_TTL_HOURS
    db.add(UserSession(user_id=user.id, token_hash=hmac_hash(raw), kind=kind, platform=platform, ip=ip,
                       user_agent=(user_agent or "")[:300] or None, expires_at=utcnow() + timedelta(hours=ttl)))
    user.last_login_at = utcnow()
    await activity(db, user.id, f"login:{kind}", ip, user_agent)
    await db.flush()
    # Shared web/bot session hook. Email queue failure must not deny a valid login.
    try:
        async with db.begin_nested():
            from app.services.notifications import notify
            await notify(db, user.id, "new_login", "ورود جدید به حساب", "ورود جدیدی به حساب شما انجام شد. اگر شما نبودید، نشست‌های فعال را بررسی و لغو کنید.", "/account/security", channels=("email",))
    except Exception:
        logger.warning("login notification queue unavailable")
    return raw


async def resolve_session(db: AsyncSession, raw_token: str) -> tuple[UserSession, User] | None:
    if not raw_token or len(raw_token) > 128:
        return None
    sess = (await db.execute(select(UserSession).where(UserSession.token_hash == hmac_hash(raw_token)))).scalar_one_or_none()
    if not sess or sess.revoked_at or sess.expires_at < utcnow():
        return None
    user = await db.get(User, sess.user_id)
    if not user or user.status != "active":
        return None
    if not sess.last_seen_at or sess.last_seen_at < utcnow() - timedelta(minutes=5):
        await db.execute(update(UserSession).where(UserSession.id == sess.id).values(last_seen_at=utcnow()))
        await db.commit()
    return sess, user


async def revoke_session(db: AsyncSession, session_id: int, user_id: int) -> None:
    await db.execute(update(UserSession).where(UserSession.id == session_id, UserSession.user_id == user_id,
                                               UserSession.revoked_at.is_(None)).values(revoked_at=utcnow()))


async def revoke_all(db: AsyncSession, user_id: int) -> None:
    await db.execute(update(UserSession).where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None)).values(revoked_at=utcnow()))


# ------------------------------------------------------------------ TOTP MFA (staff)
async def totp_setup(db: AsyncSession, user: User) -> dict:
    if user.totp_enabled:
        raise Conflict("احراز هویت دومرحله‌ای قبلاً فعال شده است.")
    secret = pyotp.random_base32()
    user.totp_secret_enc = encrypt(secret)
    await db.flush()
    uri = pyotp.TOTP(secret).provisioning_uri(name=user.phone or str(user.id), issuer_name="JB-Store")
    return {"secret": secret, "otpauth_uri": uri}


async def totp_check(user: User, code: str) -> bool:
    if not user.totp_secret_enc:
        return False
    await hit(f"totp:{user.id}", 6, 300, strict=True)
    code = normalize_digits(code or "").strip()
    return pyotp.TOTP(decrypt(user.totp_secret_enc)).verify(code, valid_window=1)


async def totp_enable(db: AsyncSession, user: User, sess: UserSession, code: str) -> None:
    if not await totp_check(user, code):
        raise Unauthorized("کد احراز هویت صحیح نیست.", code="totp_invalid")
    user.totp_enabled = True
    sess.mfa_passed = True
    await db.flush()


async def totp_verify_session(db: AsyncSession, user: User, sess: UserSession, code: str) -> None:
    if not user.totp_enabled:
        raise Conflict("احراز هویت دومرحله‌ای فعال نیست.", code="mfa_setup_required")
    if not await totp_check(user, code):
        raise Unauthorized("کد احراز هویت صحیح نیست.", code="totp_invalid")
    sess.mfa_passed = True
    await db.flush()


# ------------------------------------------------------------------ messenger identities
async def bot_identity_user(db: AsyncSession, platform: str, external_id: str, username: str | None,
                            display_name: str | None, chat_id: str | None) -> User:
    ident = (await db.execute(select(UserIdentity).where(UserIdentity.platform == platform,
                                                         UserIdentity.external_id == external_id))).scalar_one_or_none()
    if ident:
        ident.username, ident.display_name, ident.chat_id = username, display_name, chat_id or ident.chat_id
        return await db.get(User, ident.user_id)
    user = User(full_name=display_name, status="active", roles=[], identities=[])
    db.add(user)
    await db.flush()
    db.add(UserIdentity(user_id=user.id, platform=platform, external_id=external_id, username=username,
                        display_name=display_name, chat_id=chat_id))
    await db.flush()
    return user


async def _user_has_history(db: AsyncSession, user_id: int) -> bool:
    orders = (await db.execute(select(func.count()).select_from(Order).where(Order.user_id == user_id))).scalar_one()
    tickets = (await db.execute(select(func.count()).select_from(Ticket).where(Ticket.user_id == user_id))).scalar_one()
    bal = (await db.execute(select(Wallet.balance).where(Wallet.user_id == user_id))).scalar_one_or_none()
    return bool(orders or tickets or (bal and bal > 0))


async def _move_identity(db: AsyncSession, ident: UserIdentity, target: User) -> None:
    if ident.user_id == target.id:
        return
    old = await db.get(User, ident.user_id)
    if old and old.phone is None and await _user_has_history(db, old.id):
        raise Conflict("این حساب پیام‌رسان سابقه خرید جداگانه دارد. برای ادغام حساب‌ها با پشتیبانی تماس بگیرید.", code="merge_requires_support")
    clash = (await db.execute(select(UserIdentity).where(UserIdentity.user_id == target.id, UserIdentity.platform == ident.platform))).scalar_one_or_none()
    if clash:
        raise Conflict("یک حساب دیگر از این پیام‌رسان قبلاً به این کاربر متصل شده است.", code="identity_exists")
    ident.user_id, ident.linked_at = target.id, utcnow()
    if old and old.phone is None:
        old.status = "merged"
        await revoke_all(db, old.id)
    await db.flush()


async def create_link_code(user: User) -> str:
    """Web user -> one-time code to send to the bot (/link CODE). Proves ownership of the web account."""
    code = random_code(8)
    await get_redis().set(f"link:{code}", str(user.id), ex=600)
    return code


async def consume_link_code(db: AsyncSession, platform: str, external_id: str, code: str) -> User:
    redis = get_redis()
    await hit(f"link:{platform}:{external_id}", 5, 600, strict=True)
    key = f"link:{normalize_digits(code).strip().upper()}"
    user_id = await redis.getdel(key)
    if not user_id:
        raise ValidationFailed("کد اتصال نامعتبر یا منقضی است.", code="link_invalid")
    target = await db.get(User, int(user_id))
    ident = (await db.execute(select(UserIdentity).where(UserIdentity.platform == platform, UserIdentity.external_id == external_id))).scalar_one()
    await _move_identity(db, ident, target)
    await activity(db, target.id, f"account_linked:{platform}")
    return target


async def verify_contact(db: AsyncSession, platform: str, external_id: str, phone: str) -> User:
    """Called by the bot ONLY with a contact the user shared about themself (contact.user_id == from.id)."""
    phone = normalize_phone(phone)
    ident = (await db.execute(select(UserIdentity).where(UserIdentity.platform == platform, UserIdentity.external_id == external_id))).scalar_one()
    owner = (await db.execute(select(User).where(User.phone == phone))).scalar_one_or_none()
    current = await db.get(User, ident.user_id)
    if owner is None:
        if current.phone is None:
            current.phone = phone
        elif current.phone != phone:
            raise Conflict("این حساب پیام‌رسان به شماره دیگری متصل است.", code="phone_mismatch")
        target = current
    else:
        await _move_identity(db, ident, owner)
        target = owner
    ident.phone_verified_at = utcnow()
    await db.flush()
    return target
