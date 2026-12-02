"""SMS delivery (OTP + optional notifications).

Providers
---------
* **melipayamak** (primary) — official docs: https://www.melipayamak.com/api/
  - mode ``rest`` (default): ``POST https://rest.payamak-panel.com/api/SendSMS/{Method}`` (form-encoded),
    auth = panel username + panel **APIKey** (sent in the ``password`` field, as the panel requires when
    "ApiKey instead of password" is enforced). Response ``{"Value", "RetStatus", "StrRetStatus"}``;
    a send succeeds only when ``RetStatus == 1`` and ``Value`` is a recId (> 15 digits), otherwise ``Value``
    is a documented error code.
      * OTP  -> ``BaseServiceNumber`` (shared service line + approved pattern ``bodyId``, args joined by ``;``)
      * text -> ``SendSMS`` (dedicated line ``from``) — only for notifications, never for OTP
      * ``GetCredit`` for the admin status panel
  - mode ``console``: ``POST https://console.melipayamak.com/api/send/shared/{token}`` JSON
    ``{"bodyId", "to", "args"}`` -> ``{"recId", "status"}``.
* **kavenegar** — legacy ``verify/lookup`` support kept for compatibility.

Security rules enforced here: credentials/tokens never appear in logs or exception text (httpx exceptions
contain the URL, which in console mode contains the token, so they are never stringified); the OTP code is
never logged; phone numbers are masked. Requests time out after ``SMS_TIMEOUT_SECONDS`` with TLS verification
on. A read timeout *after* the request was transmitted is reported as ``SmsUncertain`` and is never retried
automatically (the message may already have been delivered and charged).
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass

import httpx

from app.core.config import settings
from app.services.common import normalize_digits

logger = logging.getLogger("sms")

_PHONE_RE = re.compile(r"^09\d{9}$")
_URL_RE = re.compile(r"(https?://|www\.)\S+|\b[\w-]+\.(ir|com|net|org|me|io|app)\b", re.I)


# ------------------------------------------------------------------ errors
class SmsError(Exception):
    """A definite failure: the provider did NOT accept the message.

    ``code``: stable machine code (e.g. ``mp_35``); ``kind``: recipient | config | transient | content;
    ``user_message``: safe Persian text for end users; ``admin_message``: detailed Persian text for staff/logs.
    """

    def __init__(self, code: str, kind: str, admin_message: str, user_message: str | None = None):
        super().__init__(f"{code}: {admin_message}")
        self.code, self.kind, self.admin_message = code, kind, admin_message
        self.user_message = user_message or GENERIC_USER_MESSAGE

    @property
    def retryable(self) -> bool:
        return self.kind == "transient"


class SmsDisabled(SmsError):
    def __init__(self, admin_message: str = "سرویس پیامک پیکربندی نشده است."):
        super().__init__("sms_disabled", "config", admin_message, "ارسال پیامک فعال نیست.")


class SmsUncertain(Exception):
    """The request was sent but no reliable answer arrived (e.g. read timeout). Do not auto-retry."""


GENERIC_USER_MESSAGE = "ارسال پیامک با خطا مواجه شد. لطفاً چند دقیقه دیگر دوباره تلاش کنید."


@dataclass(frozen=True)
class SmsResult:
    provider: str
    message_id: str


# ------------------------------------------------------------------ Melipayamak error catalogue (official docs)
# kind: recipient (bad number — tell the user), config (panel/pattern/IP setup — admin must fix),
#       transient (may succeed later), content (text rejected)
_MP_COMMON: dict[str, tuple[str, str]] = {
    "-111": ("config", "IP درخواست‌کننده نامعتبر است (IP سرور در فهرست IPهای مجاز پنل نیست)."),
    "-110": ("config", "پنل الزام می‌کند به جای رمز عبور از APIKey استفاده شود (MELIPAYAMAK_API_KEY)."),
    "-109": ("config", "تنظیم IP مجاز برای استفاده از API در پنل ملی پیامک الزامی است."),
    "-108": ("config", "IP سرور به دلیل تلاش‌های ناموفق در ملی پیامک مسدود شده است."),
    "0": ("config", "نام کاربری یا APIKey ملی پیامک اشتباه است."),
    "2": ("transient", "اعتبار پنل ملی پیامک کافی نیست."),
    "6": ("transient", "سامانه ملی پیامک در حال بروزرسانی است."),
    "7": ("content", "متن پیام حاوی کلمه فیلترشده است."),
    "10": ("config", "کاربر پنل ملی پیامک فعال نیست."),
    "11": ("transient", "پیام ارسال نشد."),
    "12": ("config", "مدارک کاربر پنل ملی پیامک کامل نیست."),
    "16": ("recipient", "شماره گیرنده یافت نشد."),
    "17": ("content", "متن پیامک خالی است."),
    "18": ("recipient", "شماره گیرنده نامعتبر است."),
    "35": ("recipient", "شماره گیرنده در لیست سیاه مخابرات قرار دارد."),
}
_MP_PATTERN: dict[str, tuple[str, str]] = {
    "-10": ("content", "متغیرهای الگو حاوی لینک هستند."),
    "-7": ("config", "خطا در شماره فرستنده (خط خدماتی) — با پشتیبانی ملی پیامک تماس بگیرید."),
    "-6": ("transient", "خطای داخلی ملی پیامک."),
    "-5": ("config", "متغیرهای ارسالی با الگو (bodyId) همخوانی ندارند؛ الگوی OTP باید دقیقاً یک متغیر {0} داشته باشد."),
    "-4": ("config", "کد الگو (bodyId) صحیح نیست یا هنوز تأیید نشده است."),
    "-3": ("config", "خط ارسالی در سیستم تعریف نشده است."),
    "-2": ("recipient", "در ارسال پیامک الگو فقط یک شماره مجاز است."),
    "-1": ("config", "دسترسی وب‌سرویس در پنل ملی پیامک غیرفعال است."),
    "19": ("transient", "سقف ارسال ساعتی برای این شماره پر شده است."),
}
_MP_SIMPLE: dict[str, tuple[str, str]] = {
    "3": ("transient", "سقف ارسال روزانه پر شده است."),
    "4": ("transient", "سقف حجم ارسال پر شده است."),
    "5": ("config", "شماره فرستنده (MELIPAYAMAK_SENDER) معتبر نیست."),
    "9": ("config", "ارسال از خطوط عمومی از طریق وب‌سرویس مجاز نیست؛ از خط اختصاصی یا الگو استفاده کنید."),
    "14": ("content", "متن پیامک حاوی لینک است."),
    "15": ("config", "ارسال به بیش از یک شماره نیازمند درج «لغو11» در متن است."),
}
_RECIPIENT_USER_MESSAGES = {
    "18": "شماره موبایل برای دریافت پیامک معتبر نیست.",
    "16": "شماره موبایل برای دریافت پیامک معتبر نیست.",
    "35": "این شماره در لیست سیاه مخابرات است و پیامک دریافت نمی‌کند. لطفاً از ورود با ربات تلگرام یا بله استفاده کنید.",
    "19": "برای این شماره بیش از حد پیامک ارسال شده است. لطفاً کمی بعد تلاش کنید.",
}


def mask_phone(phone: str) -> str:
    p = phone or ""
    return f"{p[:4]}***{p[-3:]}" if len(p) >= 8 else "***"


def _normalize_recipient(phone: str) -> str:
    p = re.sub(r"[\s\-()]", "", normalize_digits(phone or ""))
    if p.startswith("+98"):
        p = "0" + p[3:]
    elif p.startswith("0098"):
        p = "0" + p[4:]
    if not _PHONE_RE.match(p):
        raise SmsError("invalid_recipient", "recipient", "شماره گیرنده نامعتبر است.", "شماره موبایل معتبر نیست.")
    return p


def _body_id(raw: str, name: str) -> int:
    v = normalize_digits(raw or "").strip()
    if not v.isdigit() or int(v) <= 0:
        raise SmsDisabled(f"{name} تنظیم نشده یا نامعتبر است.")
    return int(v)


def _pattern_arg(value: str, limit: int) -> str:
    """Pattern variables are joined with ';' and links are rejected (-10) — sanitize both."""
    v = _URL_RE.sub("", str(value or "")).replace(";", "،").replace("\r", " ").replace("\n", " ")
    v = re.sub(r"\s{2,}", " ", v).strip()
    return v[:limit] or "-"


def _mp_error(method: str, code: str, str_status: str = "") -> SmsError:
    table = {**_MP_COMMON, **(_MP_PATTERN if method == "BaseServiceNumber" else _MP_SIMPLE)}
    kind, msg = table.get(code, ("transient", f"خطای ناشناخته از ملی پیامک (کد {code})."))
    if str_status and code not in table:
        msg += f" پاسخ سرویس: {str_status[:120]}"
    user = _RECIPIENT_USER_MESSAGES.get(code) if kind in ("recipient", "transient") else None
    return SmsError(f"mp_{code}", kind, msg, user)


# ------------------------------------------------------------------ transport
# Test-only injection point (httpx.MockTransport in tests/test_sms.py). Always None in the application.
_transport: httpx.AsyncBaseTransport | None = None


async def _post(url: str, *, data: dict | None = None, json: dict | None = None) -> httpx.Response:
    """POST with strict timeout; maps transport errors without ever exposing the URL (may contain a token)."""
    timeout = httpx.Timeout(settings.SMS_TIMEOUT_SECONDS, connect=min(5.0, settings.SMS_TIMEOUT_SECONDS))
    try:
        async with httpx.AsyncClient(transport=_transport, timeout=timeout, verify=True, follow_redirects=False,
                                     headers={"Accept": "application/json", "User-Agent": "JB-Store/1.0"}) as client:
            return await client.post(url, data=data, json=json)
    except (httpx.ConnectTimeout, httpx.ConnectError, httpx.PoolTimeout) as exc:
        raise SmsError("network", "transient", f"اتصال به سرور پیامک برقرار نشد ({exc.__class__.__name__}).") from None
    except (httpx.ReadTimeout, httpx.WriteTimeout, httpx.RemoteProtocolError, httpx.ReadError) as exc:
        raise SmsUncertain(f"پاسخ سرور پیامک دریافت نشد ({exc.__class__.__name__}); وضعیت ارسال نامشخص است.") from None
    except httpx.HTTPError as exc:
        raise SmsError("network", "transient", f"خطای ارتباط با سرور پیامک ({exc.__class__.__name__}).") from None


def _json(resp: httpx.Response) -> dict:
    if resp.status_code in (401, 403):
        raise SmsError(f"http_{resp.status_code}", "config", f"احراز هویت سرور پیامک رد شد (HTTP {resp.status_code}).")
    if resp.status_code >= 500:
        raise SmsError(f"http_{resp.status_code}", "transient", f"خطای سرور پیامک (HTTP {resp.status_code}).")
    try:
        data = resp.json()
    except ValueError:
        raise SmsError("bad_response", "transient", f"پاسخ نامعتبر از سرور پیامک (HTTP {resp.status_code}).") from None
    if not isinstance(data, dict):
        raise SmsError("bad_response", "transient", "قالب پاسخ سرور پیامک نامعتبر است.")
    return data


# ------------------------------------------------------------------ Melipayamak
def _mp_rest_auth() -> dict:
    user = settings.MELIPAYAMAK_USERNAME.strip()
    # the panel shows the APIKey possibly with Persian digits — normalize, never log
    key = normalize_digits(settings.MELIPAYAMAK_API_KEY).strip()
    if not user or not key:
        raise SmsDisabled("MELIPAYAMAK_USERNAME / MELIPAYAMAK_API_KEY تنظیم نشده است.")
    return {"username": user, "password": key}


def _mp_rest_url(method: str) -> str:
    return f"{settings.MELIPAYAMAK_REST_URL.rstrip('/')}/api/SendSMS/{method}"


def _mp_rest_result(method: str, data: dict) -> str:
    value = str(data.get("Value") if data.get("Value") is not None else "").strip()
    try:
        ret = int(data.get("RetStatus"))
    except (TypeError, ValueError):
        ret = None
    str_status = str(data.get("StrRetStatus") or "")
    if ret == 1 and value.isdigit() and len(value) > 15:
        return value
    if re.fullmatch(r"-?\d{1,5}", value):
        raise _mp_error(method, value, str_status)
    if ret is not None and ret != 1:
        raise _mp_error(method, str(ret), str_status)
    raise SmsError("bad_response", "transient", f"پاسخ غیرمنتظره از ملی پیامک ({str_status[:80] or 'بدون وضعیت'}).")


async def _mp_send_pattern(to: str, body_id: int, args: list[str]) -> str:
    mode = settings.MELIPAYAMAK_MODE.strip().lower()
    if mode == "console":
        token = settings.MELIPAYAMAK_CONSOLE_TOKEN.strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]{16,128}", token):
            raise SmsDisabled("MELIPAYAMAK_CONSOLE_TOKEN تنظیم نشده یا نامعتبر است.")
        url = f"{settings.MELIPAYAMAK_CONSOLE_URL.rstrip('/')}/api/send/shared/{token}"
        data = _json(await _post(url, json={"bodyId": body_id, "to": to, "args": args}))
        rec = data.get("recId")
        status = str(data.get("status") or "")
        try:
            rec_int = int(rec)
        except (TypeError, ValueError):
            rec_int = None
        # the console answers HTTP 200 even on failure; a real recId is a large positive id
        if rec_int is not None and rec_int > 1000:
            return str(rec_int)
        if rec_int is not None and str(rec_int) in {**_MP_COMMON, **_MP_PATTERN}:
            raise _mp_error("BaseServiceNumber", str(rec_int), status)
        raise SmsError("mp_console", "config", f"کنسول ملی پیامک ارسال را نپذیرفت: {status[:150] or 'بدون پیام'}"
                       " (تنظیمات کنسول، توکن و الگو را بررسی کنید).")
    if mode != "rest":
        raise SmsDisabled("MELIPAYAMAK_MODE باید rest یا console باشد.")
    form = {**_mp_rest_auth(), "to": to, "bodyId": str(body_id), "text": ";".join(args)}
    data = _json(await _post(_mp_rest_url("BaseServiceNumber"), data=form))
    return _mp_rest_result("BaseServiceNumber", data)


async def _mp_send_simple(to: str, text: str) -> str:
    sender = normalize_digits(settings.MELIPAYAMAK_SENDER).strip()
    if not sender:
        raise SmsDisabled("MELIPAYAMAK_SENDER برای ارسال متن آزاد تنظیم نشده است.")
    if settings.MELIPAYAMAK_MODE.strip().lower() != "rest":
        raise SmsDisabled("ارسال متن آزاد فقط در حالت rest پشتیبانی می‌شود.")
    form = {**_mp_rest_auth(), "to": to, "from": sender, "text": text, "isFlash": "false"}
    data = _json(await _post(_mp_rest_url("SendSMS"), data=form))
    return _mp_rest_result("SendSMS", data)


# ------------------------------------------------------------------ Kavenegar (legacy)
async def _kavenegar_otp(to: str, code: str) -> str:
    key = settings.SMS_API_KEY.strip()
    if not re.fullmatch(r"[A-Za-z0-9+/=_-]{8,200}", key):
        raise SmsDisabled("SMS_API_KEY نامعتبر است.")
    resp = await _post(f"https://api.kavenegar.com/v1/{key}/verify/lookup.json",
                       data={"receptor": to, "token": code, "template": settings.SMS_OTP_TEMPLATE})
    data = _json(resp)
    ret = (data.get("return") or {}).get("status")
    if resp.status_code == 200 and ret == 200:
        entries = data.get("entries") or [{}]
        return str(entries[0].get("messageid", ""))
    raise SmsError(f"kn_{ret or resp.status_code}", "config" if resp.status_code in (401, 403, 418) else "transient",
                   f"کاوه‌نگار ارسال را نپذیرفت (کد {ret or resp.status_code}).")


# ------------------------------------------------------------------ public API
def _provider() -> str:
    if not settings.sms_enabled:
        raise SmsDisabled("سرویس پیامک پیکربندی نشده است: " + ", ".join(settings.sms_config_problems))
    return settings.SMS_PROVIDER.strip().lower()


async def send_otp(phone: str, code: str) -> SmsResult:
    """Send a login code through the provider's approved OTP pattern. Raises SmsError / SmsUncertain."""
    provider = _provider()
    to = _normalize_recipient(phone)
    code = normalize_digits(code or "").strip()
    if not re.fullmatch(r"\d{4,8}", code):
        raise ValueError("OTP code must be 4-8 digits")
    try:
        if provider == "melipayamak":
            mid = await _mp_send_pattern(to, _body_id(settings.MELIPAYAMAK_OTP_BODY_ID, "MELIPAYAMAK_OTP_BODY_ID"), [code])
        else:
            mid = await _kavenegar_otp(to, code)
    except SmsError as exc:
        logger.warning("sms otp failed", extra={"extra_data": {"provider": provider, "to": mask_phone(to),
                                                               "code": exc.code, "kind": exc.kind, "reason": exc.admin_message}})
        raise
    except SmsUncertain as exc:
        logger.warning("sms otp uncertain", extra={"extra_data": {"provider": provider, "to": mask_phone(to), "reason": str(exc)}})
        raise
    logger.info("sms otp sent", extra={"extra_data": {"provider": provider, "to": mask_phone(to), "message_id": mid}})
    return SmsResult(provider, mid)


def notifications_available() -> bool:
    """SMS notifications are opt-in and need a pattern (preferred) or a dedicated sender line."""
    if not (settings.SMS_NOTIFICATIONS_ENABLED and settings.sms_enabled):
        return False
    if settings.SMS_PROVIDER.strip().lower() != "melipayamak":
        return False
    return bool(settings.MELIPAYAMAK_NOTIFY_BODY_ID.strip() or
                (settings.MELIPAYAMAK_SENDER.strip() and settings.MELIPAYAMAK_MODE.strip().lower() == "rest"))


def notify_events() -> set[str]:
    return {e.strip() for e in settings.SMS_NOTIFY_EVENTS.split(",") if e.strip()}


async def send_notification(phone: str, title: str, body: str) -> SmsResult:
    """Transactional notice. Uses MELIPAYAMAK_NOTIFY_BODY_ID ({0}=title, {1}=details) when set — patterns are
    delivered even to blacklisted numbers — otherwise free text from the dedicated MELIPAYAMAK_SENDER line."""
    if not notifications_available():
        raise SmsDisabled("اعلان پیامکی فعال یا پیکربندی نشده است.")
    to = _normalize_recipient(phone)
    try:
        if settings.MELIPAYAMAK_NOTIFY_BODY_ID.strip():
            mid = await _mp_send_pattern(to, _body_id(settings.MELIPAYAMAK_NOTIFY_BODY_ID, "MELIPAYAMAK_NOTIFY_BODY_ID"),
                                         [_pattern_arg(title, 60), _pattern_arg(body, 180)])
        else:
            text = f"{_pattern_arg(title, 60)}\n{_pattern_arg(body, 250)}\n{settings.APP_NAME}"
            mid = await _mp_send_simple(to, text)
    except SmsError as exc:
        logger.warning("sms notification failed", extra={"extra_data": {"to": mask_phone(to), "code": exc.code, "kind": exc.kind}})
        raise
    logger.info("sms notification sent", extra={"extra_data": {"to": mask_phone(to), "message_id": mid}})
    return SmsResult("melipayamak", mid)


async def get_credit() -> str | None:
    """Remaining panel credit (REST GetCredit). None when not applicable (console mode / other provider)."""
    provider = _provider()
    if provider != "melipayamak" or settings.MELIPAYAMAK_MODE.strip().lower() != "rest":
        return None
    data = _json(await _post(_mp_rest_url("GetCredit"), data=_mp_rest_auth()))
    value = str(data.get("Value") if data.get("Value") is not None else "").strip()
    try:
        ret = int(data.get("RetStatus"))
    except (TypeError, ValueError):
        ret = None
    if value in _MP_COMMON:
        raise _mp_error("GetCredit", value, str(data.get("StrRetStatus") or ""))
    if ret == 1 and re.fullmatch(r"\d+(\.\d+)?", value):
        return value
    raise SmsError("bad_response", "transient", "پاسخ نامعتبر برای استعلام اعتبار ملی پیامک.")


def status() -> dict:
    """Non-secret configuration summary for admins."""
    prov = settings.SMS_PROVIDER.strip().lower() or None
    out = {
        "provider": prov, "enabled": settings.sms_enabled, "problems": [] if settings.sms_enabled else settings.sms_config_problems,
        "mode": settings.MELIPAYAMAK_MODE.strip().lower() if prov == "melipayamak" else None,
        "otp_pattern": bool(settings.MELIPAYAMAK_OTP_BODY_ID.strip()) if prov == "melipayamak" else None,
        "notifications": {"enabled": notifications_available(), "requested": settings.SMS_NOTIFICATIONS_ENABLED,
                          "events": sorted(notify_events()),
                          "via": ("pattern" if settings.MELIPAYAMAK_NOTIFY_BODY_ID.strip() else
                                  "sender_line" if settings.MELIPAYAMAK_SENDER.strip() else None)},
    }
    if prov == "melipayamak" and settings.MELIPAYAMAK_USERNAME:
        u = settings.MELIPAYAMAK_USERNAME.strip()
        out["username"] = u[:2] + "***" + u[-2:] if len(u) > 4 else "***"
    return out
