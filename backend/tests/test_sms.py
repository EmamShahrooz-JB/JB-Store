"""Melipayamak SMS + OTP integration. The provider is replaced by an httpx.MockTransport that follows the
official REST / console contracts (https://www.melipayamak.com/api/) — test-only, never used by the app."""
from __future__ import annotations

import json
import uuid
from urllib.parse import parse_qs

import httpx
import pytest
from sqlalchemy import select

from app.core.config import Settings, settings
from app.core.database import SessionLocal
from app.core.redis import get_redis
from app.models import Notification
from app.services import notifications, sms
from tests.conftest import make_user

API_KEY = "۱۲ab34cd-56ef-7890"          # panel shows APIKeys possibly with Persian digits
API_KEY_LATIN = "12ab34cd-56ef-7890"
TOKEN = "Tok3nTok3nTok3nTok3nXYZ"
REC_ID = "5012345678901234567"


class FakeMelipayamak:
    def __init__(self):
        self.calls: list[dict] = []
        self.rest_value, self.rest_status = REC_ID, 1
        self.exc: Exception | None = None
        self.console_resp = {"recId": 4512345678, "status": "ارسال موفق بود"}
        self.credit = "1534.5"

    def handler(self, request: httpx.Request) -> httpx.Response:
        if self.exc:
            raise self.exc
        path = request.url.path
        if request.url.host == "rest.payamak-panel.com":
            form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
            self.calls.append({"path": path, "form": form, "ctype": request.headers.get("content-type")})
            if form.get("username") != "jbuser" or form.get("password") != API_KEY_LATIN:
                return httpx.Response(200, json={"Value": "0", "RetStatus": 0, "StrRetStatus": "InvalidUserPassword"})
            if path.endswith("/GetCredit"):
                return httpx.Response(200, json={"Value": self.credit, "RetStatus": 1, "StrRetStatus": "Ok"})
            return httpx.Response(200, json={"Value": self.rest_value, "RetStatus": self.rest_status, "StrRetStatus": "Ok"})
        if request.url.host == "console.melipayamak.com":
            self.calls.append({"path": path, "json": json.loads(request.content)})
            return httpx.Response(200, json=self.console_resp)
        return httpx.Response(404)


@pytest.fixture
def mp(monkeypatch):
    fake = FakeMelipayamak()
    for k, v in {"SMS_PROVIDER": "melipayamak", "MELIPAYAMAK_MODE": "rest", "MELIPAYAMAK_USERNAME": "jbuser",
                 "MELIPAYAMAK_API_KEY": API_KEY, "MELIPAYAMAK_OTP_BODY_ID": "۲۷۴۱۵۸", "MELIPAYAMAK_CONSOLE_TOKEN": "",
                 "MELIPAYAMAK_NOTIFY_BODY_ID": "", "MELIPAYAMAK_SENDER": "", "SMS_NOTIFICATIONS_ENABLED": False}.items():
        monkeypatch.setattr(settings, k, v)
    monkeypatch.setattr(sms, "_transport", httpx.MockTransport(fake.handler))
    yield fake


def _phone() -> str:
    return "0935" + str(uuid.uuid4().int)[:7]


# ------------------------------------------------------------------ configuration
def test_config_disabled_until_complete():
    base = dict(_env_file=None, APP_ENV="development", ADMIN_PATH="abcdefghijklmnop")
    assert Settings(**base).sms_enabled is False
    s = Settings(**base, SMS_PROVIDER="melipayamak", MELIPAYAMAK_USERNAME="u")
    assert not s.sms_enabled and {"MELIPAYAMAK_API_KEY", "MELIPAYAMAK_OTP_BODY_ID"} <= set(s.sms_config_problems)
    s = Settings(**base, SMS_PROVIDER="melipayamak", MELIPAYAMAK_USERNAME="u", MELIPAYAMAK_API_KEY="k", MELIPAYAMAK_OTP_BODY_ID="abc")
    assert s.sms_config_problems == ["MELIPAYAMAK_OTP_BODY_ID"]
    s = Settings(**base, SMS_PROVIDER="melipayamak", MELIPAYAMAK_MODE="console", MELIPAYAMAK_CONSOLE_TOKEN="short",
                 MELIPAYAMAK_OTP_BODY_ID="12")
    assert s.sms_config_problems == ["MELIPAYAMAK_CONSOLE_TOKEN"]


def test_production_rejects_half_configured_sms():
    strong = "x" * 40
    base = dict(_env_file=None, APP_ENV="production", ADMIN_PATH="ops-abcdefghijklmnop", SECRET_KEY=strong + "1",
                JWT_SECRET_KEY=strong + "2", DATA_ENCRYPTION_KEY=strong + "3", BOT_INTERNAL_TOKEN=strong + "4", APP_DEBUG=False)
    with pytest.raises(ValueError, match="SMS config incomplete"):
        Settings(**base, SMS_PROVIDER="melipayamak", MELIPAYAMAK_USERNAME="u")
    Settings(**base)  # SMS simply off is a valid production state (feature disabled, reported in /health)


# ------------------------------------------------------------------ REST BaseServiceNumber
async def test_rest_pattern_send_contract(mp):
    phone = _phone()
    res = await sms.send_otp("+98" + phone[1:], "۴۸۲۹۱۷")
    assert res.message_id == REC_ID and res.provider == "melipayamak"
    call = mp.calls[-1]
    assert call["path"] == "/api/SendSMS/BaseServiceNumber"
    assert call["ctype"].startswith("application/x-www-form-urlencoded")
    assert call["form"] == {"username": "jbuser", "password": API_KEY_LATIN, "to": phone, "bodyId": "274158", "text": "482917"}


@pytest.mark.parametrize("value,kind,code", [("-4", "config", "mp_-4"), ("-5", "config", "mp_-5"), ("-111", "config", "mp_-111"),
                                             ("35", "recipient", "mp_35"), ("2", "transient", "mp_2"), ("11", "transient", "mp_11"),
                                             ("19", "transient", "mp_19"), ("777", "transient", "mp_777")])
async def test_rest_error_codes(mp, value, kind, code):
    mp.rest_value = value
    with pytest.raises(sms.SmsError) as ei:
        await sms.send_otp(_phone(), "123456")
    assert ei.value.kind == kind and ei.value.code == code and ei.value.admin_message
    assert API_KEY_LATIN not in str(ei.value) and "jbuser" not in str(ei.value)


async def test_short_value_with_retstatus_1_is_not_success(mp):
    mp.rest_value, mp.rest_status = "12345", 1
    with pytest.raises(sms.SmsError):
        await sms.send_otp(_phone(), "123456")


async def test_wrong_credentials(mp, monkeypatch):
    monkeypatch.setattr(settings, "MELIPAYAMAK_API_KEY", "wrong")
    with pytest.raises(sms.SmsError) as ei:
        await sms.send_otp(_phone(), "123456")
    assert ei.value.code == "mp_0" and ei.value.kind == "config"
    assert "wrong" not in str(ei.value)


async def test_network_errors(mp):
    mp.exc = httpx.ReadTimeout("timed out")
    with pytest.raises(sms.SmsUncertain):
        await sms.send_otp(_phone(), "123456")
    mp.exc = httpx.ConnectError("refused")
    with pytest.raises(sms.SmsError) as ei:
        await sms.send_otp(_phone(), "123456")
    assert ei.value.retryable


# ------------------------------------------------------------------ console mode
async def test_console_mode(mp, monkeypatch):
    monkeypatch.setattr(settings, "MELIPAYAMAK_MODE", "console")
    monkeypatch.setattr(settings, "MELIPAYAMAK_CONSOLE_TOKEN", TOKEN)
    phone = _phone()
    res = await sms.send_otp(phone, "111222")
    assert res.message_id == "4512345678"
    assert mp.calls[-1] == {"path": f"/api/send/shared/{TOKEN}", "json": {"bodyId": 274158, "to": phone, "args": ["111222"]}}
    mp.console_resp = {"recId": 11, "status": "به تنظیمات کنسول مراجعه کنید"}
    with pytest.raises(sms.SmsError) as ei:
        await sms.send_otp(phone, "111222")
    assert TOKEN not in str(ei.value)
    mp.exc = httpx.ConnectError("boom")
    with pytest.raises(sms.SmsError) as ei:
        await sms.send_otp(phone, "111222")
    assert TOKEN not in str(ei.value)


# ------------------------------------------------------------------ OTP login end-to-end
async def test_otp_login_via_melipayamak(client, mp):
    phone = _phone()
    r = await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    assert r.status_code == 200 and r.json()["data"]["sent_via"] == "sms", r.text
    code = mp.calls[-1]["form"]["text"]
    assert len(code) == 6 and code.isdigit()
    r = await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": code})
    assert r.status_code == 200 and r.json()["data"]["user"]["phone"] == phone
    client.cookies.clear()


async def test_otp_provider_failure_is_clear_and_code_discarded(client, mp):
    phone = _phone()
    mp.rest_value = "-4"
    r = await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    assert r.status_code == 502 and r.json()["error"]["code"] == "sms_send_failed"
    assert "bodyId" not in r.json()["error"]["message"]  # end users never see panel internals
    assert await get_redis().get(f"otp:{phone}") is None
    mp.rest_value = "35"
    r = await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    assert r.status_code == 422 and r.json()["error"]["code"] == "sms_recipient_rejected"


async def test_otp_uncertain_keeps_code(client, mp):
    phone = _phone()
    mp.exc = httpx.ReadTimeout("slow")
    r = await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    assert r.status_code == 200 and r.json()["data"]["sent_via"] == "sms"
    assert await get_redis().get(f"otp:{phone}") is not None


# ------------------------------------------------------------------ notifications
async def test_sms_notifications_pattern(mp, monkeypatch):
    monkeypatch.setattr(settings, "SMS_NOTIFICATIONS_ENABLED", True)
    monkeypatch.setattr(settings, "MELIPAYAMAK_NOTIFY_BODY_ID", "99001")
    user, _ = await make_user()
    async with SessionLocal() as db:
        await notifications.notify(db, user.id, "payment_success", "پرداخت موفق", "سفارش JB-1; پرداخت شد https://x.ir/o/1")
        await notifications.notify(db, user.id, "ticket_reply", "پاسخ تیکت", "not whitelisted")
        await db.commit()
        rows = (await db.execute(select(Notification).where(Notification.user_id == user.id, Notification.channel == "sms"))).scalars().all()
        assert [r.event for r in rows] == ["payment_success"]
        await notifications.dispatch_pending(db)
        await db.commit()
        await db.refresh(rows[0])
        assert rows[0].status == "sent"
    form = mp.calls[-1]["form"]
    assert form["bodyId"] == "99001" and form["to"] == user.phone
    title, body = form["text"].split(";")
    assert title == "پرداخت موفق" and "http" not in body and "x.ir" not in body


async def test_sms_notifications_off_by_default(mp):
    user, _ = await make_user()
    async with SessionLocal() as db:
        await notifications.notify(db, user.id, "payment_success", "پرداخت موفق", "x")
        await db.commit()
        assert (await db.execute(select(Notification).where(Notification.user_id == user.id, Notification.channel == "sms"))).first() is None


# ------------------------------------------------------------------ admin
async def test_admin_sms_status_and_test(client, mp):
    owner, h = await make_user(roles=("owner",))
    r = await client.get("/api/v1/admin/system/sms", headers=h)
    d = r.json()["data"]
    assert r.status_code == 200 and d["enabled"] and d["provider"] == "melipayamak" and d["credit"] == "1534.5"
    assert API_KEY_LATIN not in r.text and "jbuser" not in r.text
    r = await client.post("/api/v1/admin/system/sms/test", json={"phone": owner.phone}, headers=h)
    assert r.status_code == 200 and r.json()["data"]["status"] == "sent"
    _, sh = await make_user(roles=("support",))
    assert (await client.get("/api/v1/admin/system/sms", headers=sh)).status_code == 403
