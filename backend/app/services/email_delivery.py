"""Authenticated delivery for the independent JB-Store-Mail Runtime.

Production uses the HTTPS shim and a local MTA on the separate mail Runtime. Direct
SMTP is an explicit fallback only; Gmail hosts and plaintext SMTP are rejected. SMTP
credentials, debug output and arbitrary sender addresses never enter message bodies or logs.
"""
import asyncio
import json
import logging
import re
import smtplib
import socket
import ssl
import urllib.error
import urllib.request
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

# Ports we accept, and the TLS mode each one implies. Port 25 (outbound, direct-to-MX) is
# deliberately refused: it is blocked by most providers and bypasses the relay's signing.
IMPLICIT_TLS_PORTS = {465}
STARTTLS_PORTS = {587, 2525}
ALLOWED_PORTS = IMPLICIT_TLS_PORTS | STARTTLS_PORTS
# Gmail is intentionally not an allowed sender backend for this deployment. The
# mail identity belongs to the independent JB-Store-Mail Runtime.
BLOCKED_SMTP_HOSTS = {"smtp.gmail.com", "smtp.googlemail.com"}

_HOST_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$")


class EmailDeliveryError(Exception):
    def __init__(self, code: str, retryable: bool = False, *, uncertain: bool = False, retry_after: int = 120):
        super().__init__(code)
        self.code, self.retryable, self.uncertain, self.retry_after = code, retryable, uncertain, retry_after


def sender_address() -> str:
    """The envelope/DNS domain part of SMTP_FROM (empty when unparseable)."""
    source = settings.SMTP_FROM or settings.MAIL_HTTP_FROM
    return parseaddr(source or "")[1].rsplit("@", 1)[-1].strip().lower()


def allowed_from_domains() -> set[str]:
    configured = {d.strip().lower() for d in (settings.SMTP_FROM_DOMAINS or "").split(",") if d.strip()}
    if configured:
        return configured
    # Backwards compatible default: only the authenticated account's own domain.
    user = (settings.SMTP_USER or "").strip().lower()
    return {user.rsplit("@", 1)[-1]} if "@" in user else set()


def _sender_domain_problems(value: str, setting_name: str) -> list[str]:
    """Require every production From address to belong to the configured mail domain."""
    from app.services.email_verification import normalize_email

    problems: list[str] = []
    expected = (settings.MAIL_SENDER_DOMAIN or "").strip().lower().rstrip(".")
    if not expected or not _HOST_RE.fullmatch(expected) or ".." in expected:
        problems.append("MAIL_SENDER_DOMAIN is not a valid hostname")
        return problems
    if not value.strip():
        return problems
    if any(char in value for char in "\r\n"):
        problems.append(setting_name + " invalid header")
        return problems
    try:
        address = normalize_email(parseaddr(value)[1])
    except Exception:
        problems.append(setting_name + " invalid email")
        return problems
    if address.rsplit("@", 1)[-1].lower() != expected:
        problems.append(setting_name + " domain must be " + expected)
    return problems


def mail_transport() -> str:
    return (settings.MAIL_TRANSPORT or "http").strip().lower()


def config_problems() -> list[str]:
    from urllib.parse import urlsplit

    if mail_transport() == "http":
        problems = []
        url = (settings.MAIL_HTTP_URL or "").strip()
        parts = urlsplit(url)
        if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
            problems.append("MAIL_HTTP_URL must be a canonical https URL")
        token = settings.MAIL_HTTP_TOKEN.get_secret_value().strip()
        if len(token) < 32 or any(c in token for c in "\r\n "):
            problems.append("MAIL_HTTP_TOKEN must be at least 32 characters")
        if not settings.MAIL_HTTP_FROM.strip():
            problems.append("MAIL_HTTP_FROM")
        else:
            problems.extend(_sender_domain_problems(settings.MAIL_HTTP_FROM, "MAIL_HTTP_FROM"))
        site = urlsplit(settings.SITE_URL)
        if site.scheme != "https" or not site.hostname or site.username or site.password or site.query or site.fragment:
            problems.append("SITE_URL must be canonical HTTPS")
        return problems

    from app.services.email_verification import normalize_email
    problems = []
    for name in ("SMTP_HOST", "SMTP_USER", "SMTP_FROM"):
        if not getattr(settings, name).strip():
            problems.append(name)
    if not settings.SMTP_PASS.get_secret_value().strip():
        problems.append("SMTP_PASS")

    host = settings.SMTP_HOST.strip().lower()
    if host and (len(host) > 253 or not _HOST_RE.fullmatch(host) or ".." in host):
        problems.append("SMTP_HOST is not a valid hostname")
    if host in BLOCKED_SMTP_HOSTS:
        problems.append("Gmail SMTP is not allowed; use the JB-Store-Mail Runtime")

    port = settings.SMTP_PORT
    if port in IMPLICIT_TLS_PORTS:
        if not settings.SMTP_SECURE:
            problems.append("SMTP_SECURE must be true on port " + str(port))
    elif port in STARTTLS_PORTS:
        if settings.SMTP_SECURE:
            problems.append("SMTP_SECURE must be false on port " + str(port))
        if not settings.SMTP_STARTTLS:
            problems.append("STARTTLS must be enabled: unencrypted SMTP is not allowed")
    else:
        problems.append("SMTP_PORT must be one of " + "/".join(str(p) for p in sorted(ALLOWED_PORTS)))

    helo = (settings.SMTP_HELO_HOSTNAME or "").strip().lower()
    if helo and (not _HOST_RE.fullmatch(helo) or ".." in helo):
        problems.append("SMTP_HELO_HOSTNAME is not a valid hostname")

    try:
        username = normalize_email(settings.SMTP_USER)
        sender = normalize_email(parseaddr(settings.SMTP_FROM)[1])
        if any(c in settings.SMTP_FROM for c in "\r\n"):
            problems.append("SMTP_FROM invalid header")
        expected_sender_domain = (settings.MAIL_SENDER_DOMAIN or "").strip().lower().rstrip(".")
        if sender.rsplit("@", 1)[-1].lower() != expected_sender_domain:
            problems.append("SMTP_FROM domain must be " + expected_sender_domain)
        domains = allowed_from_domains()
        if not domains:
            problems.append("SMTP_FROM_DOMAINS (or an SMTP_USER with a domain) is required")
        elif sender.rsplit("@", 1)[-1] not in domains:
            # A From domain we never authorised is a spoofing risk, not a convenience.
            problems.append("SMTP_FROM domain must be one of SMTP_FROM_DOMAINS")
        if username.rsplit("@", 1)[-1] not in domains and not settings.SMTP_FROM_DOMAINS.strip():
            problems.append("SMTP_FROM_DOMAINS is required when From differs from SMTP_USER")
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
        logger.warning("ارسال ایمیل غیرفعال است؛ تنظیمات SMTP را تکمیل یا اصلاح کنید.",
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


def _deliver(to: str, subject: str, text: str, html: str | None, message_id: str, delivery_key: str) -> str:
    """Send one message over the transport selected by MAIL_TRANSPORT."""
    if mail_transport() == "http":
        return _send_http(to, subject, text, html, delivery_key)
    return _send_sync(to, subject, text, html, message_id)


def _send_http(to: str, subject: str, text: str, html: str | None, delivery_key: str) -> str:
    """POST the message to the trusted mail shim; stdlib only, no third-party client."""
    body = json.dumps({"to": to, "subject": subject, "text": text, "html": html,
                       "delivery_key": delivery_key}).encode("utf-8")
    request = urllib.request.Request(
        settings.MAIL_HTTP_URL.strip(), data=body, method="POST",
        headers={"Authorization": "Bearer " + settings.MAIL_HTTP_TOKEN.get_secret_value().strip(),
                 "Content-Type": "application/json", "User-Agent": "jb-store-mail/1"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            payload = json.loads(response.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise EmailDeliveryError("mail_http_unauthorized") from None
        if exc.code == 429:
            retry = exc.headers.get("Retry-After", "") if exc.headers else ""
            raise EmailDeliveryError("mail_http_rate_limited", True,
                                     retry_after=int(retry) if retry.isdigit() else 60) from None
        if 400 <= exc.code < 500:
            raise EmailDeliveryError("mail_http_rejected") from None
        raise EmailDeliveryError("mail_http_unavailable", True) from None
    except Exception:  # noqa: BLE001 - network, TLS and JSON failures are all retryable
        raise EmailDeliveryError("mail_http_unreachable", True) from None
    return str(payload.get("provider_message_id") or "")[:255] or make_msgid(domain=sender_address() or None)


def _send_sync(to: str, subject: str, text: str, html: str | None, message_id: str, *, check_only: bool = False) -> str:
    smtp = None
    data_started = False
    accepted = False
    try:
        host, port = settings.SMTP_HOST.strip(), settings.SMTP_PORT
        context = ssl.create_default_context()
        helo = (settings.SMTP_HELO_HOSTNAME or "").strip()
        if port in IMPLICIT_TLS_PORTS:
            smtp = smtplib.SMTP_SSL(host, port, timeout=12, context=context)
        else:
            smtp = smtplib.SMTP(host, port, timeout=12)
        if helo:
            smtp.local_hostname = helo  # HELO/EHLO name a matching PTR record expects.
        smtp.ehlo()
        if port in STARTTLS_PORTS:
            if not smtp.has_extn("starttls"):
                raise EmailDeliveryError("smtp_starttls_unavailable")
            smtp.starttls(context=context)
        smtp.ehlo()  # Authenticate ONLY after certificate-verified TLS has been established.
        if not smtp.has_extn("auth") and port in STARTTLS_PORTS:
            raise EmailDeliveryError("smtp_auth_unavailable")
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


def _check_http() -> str:
    """Health check for the HTTP transport; proves URL, TLS and token in one request."""
    url = settings.MAIL_HTTP_URL.strip().rsplit("/send", 1)[0] + "/healthz"
    request = urllib.request.Request(url, method="GET", headers={
        "Authorization": "Bearer " + settings.MAIL_HTTP_TOKEN.get_secret_value().strip(),
        "User-Agent": "jb-store-mail/1"})
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return "http_ok" if response.status == 200 else "http_status_" + str(response.status)
    except urllib.error.HTTPError as exc:
        raise EmailDeliveryError("mail_http_unauthorized" if exc.code == 401 else "mail_http_unavailable",
                                 exc.code != 401) from None
    except Exception:  # noqa: BLE001
        raise EmailDeliveryError("mail_http_unreachable", True) from None


async def check_connection() -> str:
    if not configured():
        raise EmailDeliveryError("email_not_configured")
    if mail_transport() == "http":
        return await asyncio.to_thread(_check_http)
    return await asyncio.to_thread(_send_sync, "", "", "", None, "", check_only=True)


def _account_id() -> str:
    """Quota/cooldown identity that exists for both transports."""
    identity = settings.SMTP_USER or settings.MAIL_HTTP_FROM or "mail-host"
    return hmac_hash(identity.strip().lower())


async def _quota() -> None:
    # Security quota is independent of the optional general RATE_LIMIT_ENABLED flag.
    # Atomic reservation, shared by API/worker replicas; Redis failure fails closed.
    account = _account_id()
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
        row.message_id = row.message_id or make_msgid(domain=sender_address() or None)
        message_id = row.message_id
        await db.commit()
    try:
        result = await asyncio.to_thread(_deliver, to, subject, text, html, message_id, key)
    except EmailDeliveryError as exc:
        if exc.code in ("smtp_quota", "smtp_authentication"):
            try:
                await get_redis().set("smtp:cooldown:" + _account_id(), "1", ex=exc.retry_after)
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
        # Keep the id the server actually assigned, so an idempotent replay returns the same value.
        row.message_id = result or row.message_id
        await db.commit()
    logger.info("SMTP message accepted", extra={"extra_data": {"delivery_key": key}})
    return result
