"""Email ownership proof, not a login/session token. No account discovery endpoint."""
from datetime import timedelta
import re
import json
from app.core.crypto import random_digits, constant_eq

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import decrypt, encrypt, hmac_hash, random_token
from app.core.errors import FeatureDisabled, RateLimited, ValidationFailed
from app.core.ratelimit import hit
from app.models import EmailVerification, User
from app.services import email_delivery
from app.services.audit import activity
from app.services.common import utcnow

TTL_SECONDS = 1800
COOLDOWN_SECONDS = 60
TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{43}$")
EMAIL_RE = re.compile(r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$")


def normalize_email(value: str) -> str:
    value = (value or "").strip().lower()
    if (len(value) > 255 or not EMAIL_RE.fullmatch(value) or ".." in value or
            len(value.split("@", 1)[0]) > 64 or value.startswith(".") or ".@" in value or
            any(not part or len(part) > 63 or part.startswith("-") or part.endswith("-")
                for part in value.split("@")[-1].split("."))):
        raise ValidationFailed("آدرس ایمیل معتبر نیست.", code="invalid_email")
    return value


async def lock_user(db: AsyncSession, user_id: int) -> User:
    return (await db.execute(select(User).where(User.id == user_id).with_for_update()
                             .execution_options(populate_existing=True))).scalar_one()


async def cancel_pending(db: AsyncSession, user_id: int) -> None:
    await db.execute(update(EmailVerification).where(
        EmailVerification.user_id == user_id, EmailVerification.used_at.is_(None),
        EmailVerification.status.not_in(("cancelled", "expired")),
    ).values(status="cancelled", delivery_token_enc=None))


async def set_email(db: AsyncSession, user_id: int, value: str | None) -> User:
    """All profile email writes must go through here, clearing proof and old links atomically."""
    normalized = normalize_email(value) if value else None
    user = await lock_user(db, user_id)
    if user.email != normalized:
        await cancel_pending(db, user.id)
        user.email, user.email_verified_at = normalized, None
        await activity(db, user.id, "email_changed")  # Never persist the address/token in activity metadata.
        await db.flush()
    return user


async def request_verification(db: AsyncSession, user_id: int, ip: str) -> dict:
    if not email_delivery.configured():
        raise FeatureDisabled("ارسال ایمیل هنوز فعال نشده است. مدیر سایت باید تنظیمات SMTP را تکمیل کند.",
                              code="email_not_configured")
    user = await lock_user(db, user_id)
    if not user.email:
        raise ValidationFailed("ابتدا آدرس ایمیل خود را ثبت کنید.", code="email_required")
    email = normalize_email(user.email)
    if user.email_verified_at:
        return {"status": "verified", "retry_after": 0}
    # Privacy-safe keys; account + destination + IP quotas. Redis failures fail closed.
    await hit("email-verify:ip:" + hmac_hash(ip), 20, 3600, strict=True)
    await hit("email-verify:address:" + hmac_hash(email), 6, 3600, strict=True)
    now = utcnow()
    last = (await db.execute(select(EmailVerification.created_at).where(
        EmailVerification.user_id == user.id).order_by(EmailVerification.id.desc()).limit(1))).scalar_one_or_none()
    if last and (now - last).total_seconds() < COOLDOWN_SECONDS:
        remaining = max(1, COOLDOWN_SECONDS - int((now - last).total_seconds()))
        raise RateLimited("برای ارسال مجدد کمی صبر کنید.", details={"retry_after": remaining})
    count = (await db.execute(select(func.count()).select_from(EmailVerification).where(
        EmailVerification.user_id == user.id, EmailVerification.created_at > now - timedelta(hours=24)))).scalar_one()
    if count >= 10:
        raise RateLimited("سقف ارسال روزانهٔ ایمیل تأیید رسیده است. فردا دوباره تلاش کنید.")
    await cancel_pending(db, user.id)
    token = random_token(32)  # Strong link token; independent short code is rate limited.
    code = random_digits(6)
    db.add(EmailVerification(user_id=user.id, email=email,
        token_hash=hmac_hash("email-verification:" + token), delivery_token_enc=encrypt(json.dumps({"token": token, "code": code})),
        code_hash=hmac_hash("email-code:" + str(user.id) + ":" + email + ":" + code),
        expires_at=now + timedelta(seconds=TTL_SECONDS), next_attempt_at=now))
    await activity(db, user.id, "email_verification_requested")
    await db.flush()
    # Deliberately queued, NOT "sent": the worker/network can fail independently of registration.
    return {"status": "queued", "retry_after": COOLDOWN_SECONDS, "expires_in": TTL_SECONDS}


async def confirm(db: AsyncSession, token: str, ip: str) -> dict:
    """Consume a link token exactly once.

    The three failure codes exist so the page can tell the owner what happened
    ("expired" and "already used" are recoverable, "invalid" is not). They reveal
    nothing about an account: no address, no id, no existence of a user — only the
    state of the opaque token the caller already holds.
    """
    await hit("email-confirm:ip:" + hmac_hash(ip), 30, 600, strict=True)
    invalid = ValidationFailed(
        "این لینک تأیید معتبر نیست. اگر ایمیل تأیید را دریافت کرده‌اید، لینک جدید درخواست کنید.",
        code="email_token_invalid")
    if not TOKEN_RE.fullmatch(token):
        raise invalid
    digest = hmac_hash("email-verification:" + token)
    found = (await db.execute(select(EmailVerification.user_id, EmailVerification.id).where(
        EmailVerification.token_hash == digest))).first()
    if not found:
        raise invalid
    user = await lock_user(db, found.user_id)
    row = (await db.execute(select(EmailVerification).where(EmailVerification.id == found.id)
                            .with_for_update().execution_options(populate_existing=True))).scalar_one()
    if row.used_at or row.status == "verified":
        raise ValidationFailed("این لینک قبلاً استفاده شده است و دیگر معتبر نیست.",
                               code="email_token_used")
    if row.status == "expired" or row.expires_at <= utcnow():
        raise ValidationFailed("اعتبار این لینک تأیید تمام شده است. لینک تازه درخواست کنید.",
                               code="email_token_expired")
    # Cancelled/locked rows and rows for a different address are indistinguishable
    # from an unknown token: saying more would confirm that an address once existed.
    if row.status in ("cancelled", "locked") or user.email != row.email or user.status != "active":
        raise invalid
    now = utcnow()
    row.used_at, row.delivery_token_enc, row.status = now, None, "verified"
    user.email_verified_at = now
    await _welcome(db, user)
    await activity(db, user.id, "email_verified")
    await db.flush()
    return {"status": "verified"}  # No personal data or auth/session credentials returned.


def message(token: str, code: str | None = None, email: str | None = None) -> tuple[str, str]:
    """Verification mail: one action (confirm this address), nothing else to click."""
    from app.services.email_templates import verification
    return verification(code, link="/verify-email#token=" + token,
                        expires_minutes=TTL_SECONDS // 60, email=email)


async def _welcome(db: AsyncSession, user: User) -> None:
    from app.services.notifications import notify
    await notify(db, user.id, "welcome", "به جی‌بی استور خوش آمدید", "ایمیل شما تأیید شد. از حساب خود می‌توانید سفارش‌ها، پرداخت‌ها و تنظیمات امنیتی را مدیریت کنید.", "/account", channels=("email",))


async def confirm_code(db: AsyncSession, user_id: int, code: str, ip: str) -> bool:
    # Caller must COMMIT even on False, to persist failed attempts.
    await hit("email-code:ip:" + hmac_hash(ip), 30, 600, strict=True)
    await hit("email-code:user:" + str(user_id), 10, 600, strict=True)
    user = await lock_user(db, user_id)
    row = (await db.execute(select(EmailVerification).where(EmailVerification.user_id == user_id)
                           .order_by(EmailVerification.id.desc()).limit(1).with_for_update())).scalar_one_or_none()
    if (not row or not row.code_hash or row.used_at or row.expires_at <= utcnow() or
        row.status in ("cancelled", "expired", "locked") or row.code_attempts >= 5 or
        user.email != row.email or user.status != "active" or user.email_verified_at):
        return False
    row.code_attempts += 1
    if not re.fullmatch(r"[0-9]{6}", code) or not constant_eq(row.code_hash, hmac_hash("email-code:" + str(user.id) + ":" + row.email + ":" + code)):
        if row.code_attempts >= 5:
            row.status, row.delivery_token_enc = "locked", None
        await db.flush()
        return False
    row.used_at, row.status, row.delivery_token_enc = utcnow(), "verified", None
    user.email_verified_at = utcnow()
    await _welcome(db, user)
    await activity(db, user.id, "email_verified")
    await db.flush()
    return True


async def dispatch_pending(db: AsyncSession, limit: int = 1) -> int:
    # Retain recent rows for abuse quotas/diagnostics; ownership truth remains on the user.
    await db.execute(delete(EmailVerification).where(EmailVerification.created_at < utcnow() - timedelta(days=7)))
    # Clear expired encrypted delivery data even when sending is disabled.
    await db.execute(update(EmailVerification).where(EmailVerification.expires_at <= utcnow(),
        EmailVerification.delivery_token_enc.is_not(None)).values(delivery_token_enc=None, status="expired"))
    if not email_delivery.configured():
        return 0
    ids = (await db.execute(select(EmailVerification.id, EmailVerification.user_id).where(
        EmailVerification.status == "queued", EmailVerification.next_attempt_at <= utcnow(),
        EmailVerification.expires_at > utcnow()).order_by(EmailVerification.id).limit(limit))).all()
    dispatched = 0
    for item in ids:
        # Same lock order as request/change/confirm. Avoid races between old address sends and changes.
        user = (await db.execute(select(User).where(User.id == item.user_id).with_for_update(skip_locked=True)
                                 .execution_options(populate_existing=True))).scalar_one_or_none()
        if not user:
            continue
        row = (await db.execute(select(EmailVerification).where(EmailVerification.id == item.id)
            .with_for_update(skip_locked=True).execution_options(populate_existing=True))).scalar_one_or_none()
        if not row or row.status != "queued":
            continue
        if user.status != "active" or user.email != row.email or user.email_verified_at or row.used_at:
            row.status, row.delivery_token_enc = "cancelled", None
            continue
        if row.expires_at <= utcnow():
            row.status, row.delivery_token_enc = "expired", None
            continue
        row.attempts += 1
        try:
            if not row.delivery_token_enc:
                raise email_delivery.EmailDeliveryError("email_delivery_material_missing")
            material = decrypt(row.delivery_token_enc)
            if material.startswith("{"):
                payload = json.loads(material)
                text, html = message(payload["token"], payload["code"], row.email)
            else:  # Previously queued link-only proofs remain deliverable.
                text, html = message(material, email=row.email)
            row.provider_message_id = await email_delivery.send(row.email, "تأیید ایمیل حساب جی‌بی استور", text, html, delivery_key=f"verification:{row.id}")
            row.status, row.sent_at, row.last_error, row.delivery_token_enc = "sent", utcnow(), None, None
            dispatched += 1
        except email_delivery.EmailDeliveryError as exc:
            row.last_error = exc.code
            if exc.retryable and row.attempts < 5:
                row.next_attempt_at = utcnow() + timedelta(seconds=max(exc.retry_after, min(60 * 2 ** row.attempts, 600)))
            else:
                row.status, row.delivery_token_enc = "uncertain" if exc.uncertain else "failed", None
        except ValueError:
            row.status, row.delivery_token_enc, row.last_error = "failed", None, "email_delivery_material_invalid"
    await db.flush()
    return dispatched


async def status(db: AsyncSession, user: User) -> dict:
    row = (await db.execute(select(EmailVerification).where(EmailVerification.user_id == user.id)
                            .order_by(EmailVerification.id.desc()).limit(1))).scalar_one_or_none()
    retry = max(0, COOLDOWN_SECONDS - int((utcnow() - row.created_at).total_seconds())) if row else 0
    state = "verified" if user.email_verified_at else "not_requested"
    if row and not user.email_verified_at and row.email == user.email:
        state = "expired" if row.expires_at <= utcnow() else row.status
    expires_at = row.expires_at.isoformat() if row and state not in ("verified", "expired") else None
    return {"email": user.email, "verified": bool(user.email_verified_at),
            "verified_at": user.email_verified_at.isoformat() if user.email_verified_at else None,
            "sending_enabled": email_delivery.configured(), "status": state, "retry_after": retry,
            "expires_at": expires_at, "cooldown_seconds": COOLDOWN_SECONDS}
