"""Authenticated Gmail SMTP only: verified STARTTLS, redacted errors and durable delivery receipts.
No port 25, Altare API, SMTP debug output, or credentials in message headers/body.
"""
import asyncio
import logging
import smtplib
import socket
import ssl
import uuid
from email import policy
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.core.config import settings
from app.core.crypto import hmac_hash
from app.core.database import SessionLocal
from app.core.redis import get_redis
from app.models import EmailDeliveryReceipt
from app.services.common import utcnow

logger = logging.getLogger("email")


class EmailDeliveryError(Exception):
    def __init__(self, code: str, retryable: bool = False, *, uncertain: bool = False, retry_after: int = 120):
        super().__init__(code)
        self.code, self.retryable, self.uncertain, self.retry_after = code, retryable, uncertain, retry_after


def config_problems() -> list[str]:
    from app.services.email_verification import normalize_email
    from urllib.parse import urlsplit
    problems = []
    for name in ("SMTP_HOST", "SMTP_USER", "SMTP_FROM"):
        if not getattr(settings, name).strip():
            problems.append(name)
    if not settings.SMTP_PASS.get_secret_value().strip():
        problems.append("SMTP_PASS")
    if settings.SMTP_HOST and settings.SMTP_HOST.strip().lower() != "smtp.gmail.com":
        problems.append("SMTP_HOST must be smtp.gmail.com")
    if settings.SMTP_PORT != 587 or settings.SMTP_SECURE or not settings.SMTP_STARTTLS:
        problems.append("require port 587, SMTP_SECURE=false, STARTTLS=true")
    try:
        username = normalize_email(settings.SMTP_USER)
        sender = normalize_email(parseaddr(settings.SMTP_FROM)[1])
        # Custom From aliases need independent Gmail verification; never assume a domain alias is authorised.
        if sender != username:
            problems.append("SMTP_FROM must match SMTP_USER")
        if any(c in settings.SMTP_FROM for c in "\r\n"):
            problems.append("SMTP_FROM invalid header")
    except Exception:
        problems.append("SMTP_USER/SMTP_FROM invalid email")
    site = urlsplit(settings.SITE_URL)
    if site.scheme != "https" or not site.hostname or site.username or site.password or site.query or site.fragment:
        problems.append("SITE_URL must be canonical HTTPS")
    return problems


def configured() -> bool:
    return not config_problems()


def log_configuration() -> None:
    problems = config_problems()
    if problems:
        logger.warning("ارسال ایمیل غیرفعال است؛ تنظیمات Gmail SMTP را تکمیل یا اصلاح کنید.",
                       extra={"extra_data": {"configuration_problems": problems}})


def _response_error(exc: smtplib.SMTPResponseException) -> EmailDeliveryError:
    code = exc.smtp_code
    detail = exc.smtp_error.lower() if isinstance(exc.smtp_error, bytes) else b""
    if any(word in detail for word in (b"quota", b"daily", b"sending limit", b"rate limit")):
        return EmailDeliveryError("smtp_quota", True, retry_after=3600)
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return EmailDeliveryError("smtp_authentication", code // 100 == 4, retry_after=600)
    if isinstance(exc, smtplib.SMTPRecipientsRefused):
        return EmailDeliveryError("smtp_recipient_rejected")
    return EmailDeliveryError("smtp_temporary" if code // 100 == 4 else "smtp_rejected", code // 100 == 4)


def _send_sync(to: str, subject: str, text: str, html: str | None, message_id: str, *, check_only: bool = False) -> str:
    smtp = None
    data_started = False
    accepted = False
    try:
        smtp = smtplib.SMTP(settings.SMTP_HOST.strip(), 587, timeout=12)
        smtp.ehlo()
        if not smtp.has_extn("starttls"):
            raise EmailDeliveryError("smtp_starttls_unavailable")
        smtp.starttls(context=ssl.create_default_context())
        smtp.ehlo()  # Authenticate ONLY after certificate-verified TLS has been established.
        smtp.login(settings.SMTP_USER.strip(), settings.SMTP_PASS.get_secret_value().replace(" ", ""))
        if check_only:
            return "smtp_authenticated"
        msg = EmailMessage(policy=policy.SMTP)
        msg["From"], msg["To"], msg["Subject"] = settings.SMTP_FROM, to, subject
        msg["Message-ID"], msg["Date"] = message_id, formatdate(localtime=False)
        msg["Auto-Submitted"] = "auto-generated"
        msg.set_content(text)
        if html:
            msg.add_alternative(html, subtype="html")
        wire = msg.as_bytes()
        code, reply = smtp.mail(parseaddr(settings.SMTP_FROM)[1])
        if code != 250:
            raise smtplib.SMTPSenderRefused(code, reply, "[redacted]")
        code, reply = smtp.rcpt(to)
        if code not in (250, 251):
            raise smtplib.SMTPResponseException(code, reply)
        data_started = True
        code, reply = smtp.data(wire)
        if code != 250:
            raise smtplib.SMTPDataError(code, reply)
        accepted = True
        return message_id
    except EmailDeliveryError:
        raise
    except smtplib.SMTPResponseException as exc:
        # A definitive negative SMTP response means not accepted; a controlled retry is safe for 4xx.
        raise _response_error(exc) from None
    except ssl.SSLCertVerificationError:
        raise EmailDeliveryError("smtp_certificate") from None
    except (smtplib.SMTPServerDisconnected, OSError, socket.timeout):
        # A disconnect during DATA may happen AFTER Google accepted the message. Never blindly retry it.
        raise EmailDeliveryError("smtp_delivery_uncertain" if data_started else "smtp_connection",
                                 retryable=not data_started, uncertain=data_started) from None
    except smtplib.SMTPException:
        raise EmailDeliveryError("smtp_protocol", uncertain=data_started) from None
    finally:
        if smtp:
            try:
                if accepted or check_only:
                    smtp.quit()
                else:
                    smtp.close()
            except Exception:
                smtp.close()  # QUIT failure cannot undo a successful DATA acknowledgement.


async def check_connection() -> str:
    if not configured():
        raise EmailDeliveryError("email_not_configured")
    return await asyncio.to_thread(_send_sync, "", "", "", None, "", check_only=True)


async def _quota() -> None:
    # Security quota is independent of the optional general RATE_LIMIT_ENABLED flag.
    # Atomic reservation, shared by API/worker replicas; Redis failure fails closed.
    account = hmac_hash(settings.SMTP_USER.strip().lower())
    keys = ["smtp:cooldown:" + account, "smtp:hour:" + account, "smtp:day:" + account]
    script = """
    if redis.call('EXISTS', KEYS[1]) == 1 then return redis.call('TTL', KEYS[1]) end
    if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[1]) then return 3600 end
    if tonumber(redis.call('GET', KEYS[3]) or '0') >= tonumber(ARGV[2]) then return 86400 end
    if redis.call('INCR', KEYS[2]) == 1 then redis.call('EXPIRE', KEYS[2], 3600) end
    if redis.call('INCR', KEYS[3]) == 1 then redis.call('EXPIRE', KEYS[3], 86400) end
    return 0
    """
    try:
        delay = int(await get_redis().eval(script, 3, *keys, settings.SMTP_HOURLY_LIMIT, settings.SMTP_DAILY_LIMIT))
    except Exception:
        raise EmailDeliveryError("smtp_rate_limiter_unavailable", True, retry_after=120) from None
    if delay:
        raise EmailDeliveryError("smtp_local_quota", True, retry_after=max(1, delay))


async def send(to: str, subject: str, text: str, html: str | None = None, *, delivery_key: str | None = None) -> str:
    from app.services.email_verification import normalize_email
    if not configured():
        log_configuration()
        raise EmailDeliveryError("email_not_configured")
    try:
        to = normalize_email(to)
    except Exception:
        raise EmailDeliveryError("smtp_recipient_invalid") from None
    if not subject or len(subject) > 300 or any(c in subject for c in "\r\n"):
        raise EmailDeliveryError("smtp_subject_invalid")
    key = delivery_key or "manual:" + uuid.uuid4().hex
    if len(key) > 160:
        raise EmailDeliveryError("smtp_delivery_key_invalid")
    fingerprint = hmac_hash(to + "\0" + subject + "\0" + text + "\0" + (html or ""))
    # Durable reservation in its own short transaction; business transaction is never committed here.
    async with SessionLocal() as db:
        await db.execute(insert(EmailDeliveryReceipt).values(key=key, status="ready", fingerprint=fingerprint)
                         .on_conflict_do_nothing(index_elements=[EmailDeliveryReceipt.key]))
        row = (await db.execute(select(EmailDeliveryReceipt).where(EmailDeliveryReceipt.key == key).with_for_update())).scalar_one()
        if row.fingerprint != fingerprint:
            raise EmailDeliveryError("smtp_delivery_key_conflict")
        if row.status == "sent":
            return row.message_id
        if row.status in ("sending", "uncertain"):
            raise EmailDeliveryError("smtp_delivery_uncertain", uncertain=True)
        if row.status == "failed":
            raise EmailDeliveryError(row.last_error or "smtp_rejected")
        if row.next_attempt_at and row.next_attempt_at > utcnow():
            raise EmailDeliveryError("smtp_backoff", True, retry_after=max(1, int((row.next_attempt_at - utcnow()).total_seconds())))
        await _quota()
        row.status = "sending"
        row.message_id = row.message_id or make_msgid(domain=settings.SMTP_USER.rsplit("@", 1)[-1])
        message_id = row.message_id
        await db.commit()
    try:
        result = await asyncio.to_thread(_send_sync, to, subject, text, html, message_id)
    except EmailDeliveryError as exc:
        if exc.code in ("smtp_quota", "smtp_authentication"):
            try:
                await get_redis().set("smtp:cooldown:" + hmac_hash(settings.SMTP_USER.strip().lower()), "1", ex=exc.retry_after)
            except Exception:
                pass  # Subsequent sends fail closed in _quota if Redis remains unavailable.
        from datetime import timedelta
        async with SessionLocal() as db:
            row = await db.get(EmailDeliveryReceipt, key)
            row.status = "uncertain" if exc.uncertain else "ready" if exc.retryable else "failed"
            row.last_error = exc.code
            row.next_attempt_at = utcnow() + timedelta(seconds=exc.retry_after) if exc.retryable else None
            await db.commit()
        raise
    async with SessionLocal() as db:
        row = await db.get(EmailDeliveryReceipt, key)
        row.status, row.sent_at, row.last_error = "sent", utcnow(), None
        await db.commit()
    logger.info("SMTP message accepted", extra={"extra_data": {"delivery_key": key}})
    return result
