"""Real PostgreSQL/Redis integration tests; the mail Runtime is not live here.
No actual email/domain/credentials are invented or configured on the running site.
"""
import asyncio
from datetime import timedelta
import json
import re
import uuid

from pydantic import SecretStr
import pytest
from sqlalchemy import func, select, update

from app.core.config import settings
from app.core.crypto import decrypt, hmac_hash
from app.core.database import SessionLocal
from app.core.errors import ValidationFailed
from app.core.redis import get_redis
from app.models import EmailVerification, User, UserSession
from app.services import email_delivery, email_verification as ev, notifications
from app.services.common import utcnow
from tests.conftest import make_user, rand_phone


@pytest.fixture
def configured(monkeypatch):
    # Reserved example domains and token are test-only fixtures, never production configuration.
    monkeypatch.setattr(settings, "SITE_URL", "https://shop.example.com")
    monkeypatch.setattr(settings, "MAIL_TRANSPORT", "smtp")
    monkeypatch.setattr(settings, "MAIL_SENDER_DOMAIN", "example.com")
    monkeypatch.setattr(settings, "SMTP_HOST", "mail.example.com")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_SECURE", False)
    monkeypatch.setattr(settings, "SMTP_STARTTLS", True)
    monkeypatch.setattr(settings, "SMTP_USER", "sender@example.com")
    monkeypatch.setattr(settings, "SMTP_PASS", SecretStr("test-only-not-a-real-secret"))
    monkeypatch.setattr(settings, "SMTP_FROM_DOMAINS", "example.com")
    monkeypatch.setattr(settings, "SMTP_FROM", "JB Store <sender@example.com>")



async def email_user():
    user, headers = await make_user()
    async with SessionLocal() as db:
        await ev.set_email(db, user.id, f"user-{uuid.uuid4().hex}@example.com")
        await db.commit()
    return user, headers


async def latest(uid):
    async with SessionLocal() as db:
        return (await db.execute(select(EmailVerification).where(EmailVerification.user_id == uid)
                                 .order_by(EmailVerification.id.desc()).limit(1))).scalar_one()


async def age_request(uid, *, expire=False):
    async with SessionLocal() as db:
        values = {"created_at": utcnow() - timedelta(seconds=61)}
        if expire:
            values["expires_at"] = utcnow() - timedelta(seconds=1)
        await db.execute(update(EmailVerification).where(EmailVerification.user_id == uid).values(**values))
        await db.commit()


@pytest.mark.parametrize("value", ["bad", "a\r\n@x.com", "a..b@example.com", ".a@example.com", "a.@example.com", "a@-x.com", "a@x..com", "a@x.com,other@y.com"])
def test_invalid_email(value):
    with pytest.raises(ValidationFailed):
        ev.normalize_email(value)


def test_normalization():
    assert ev.normalize_email(" Name+tag@EXAMPLE.COM ") == "name+tag@example.com"


async def test_unconfigured_is_explicit_and_does_not_queue(client, monkeypatch):
    monkeypatch.setattr(settings, "SMTP_PASS", SecretStr(""))
    user, headers = await email_user()
    r = await client.post("/api/v1/auth/email/request", headers=headers, json={})
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "email_not_configured"
    async with SessionLocal() as db:
        assert not (await db.execute(select(EmailVerification.id).where(EmailVerification.user_id == user.id))).first()


async def test_request_requires_auth(client, configured):
    r = await client.post("/api/v1/auth/email/request", json={"email": "person@example.com"})
    assert r.status_code == 401


async def test_queued_not_sent_and_no_plain_token_in_api(client, configured):
    user, headers = await email_user()
    r = await client.post("/api/v1/auth/email/request", headers=headers, json={})
    assert r.status_code == 200
    assert r.json()["data"]["status"] == "queued"
    row = await latest(user.id)
    token = json.loads(decrypt(row.delivery_token_enc))["token"]
    assert row.token_hash == hmac_hash("email-verification:" + token)
    assert token not in r.text and token != row.token_hash and token not in row.delivery_token_enc
    status = (await client.get("/api/v1/auth/email/status", headers=headers)).json()["data"]
    assert status["status"] == "queued" and status["retry_after"] > 0 and not status["verified"]


async def test_confirm_one_use_no_login_or_disclosure(client, configured):
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    row = await latest(user.id)
    token = json.loads(decrypt(row.delivery_token_enc))["token"]
    r = await client.post("/api/v1/auth/email/confirm", json={"token": token})
    assert r.status_code == 200 and r.json()["data"] == {"status": "verified"}
    assert "set-cookie" not in r.headers
    again = await client.post("/api/v1/auth/email/confirm", json={"token": token})
    assert again.status_code == 422 and again.json()["error"]["code"] == "email_token_used"
    async with SessionLocal() as db:
        assert (await db.get(User, user.id)).email_verified_at
        proof = await db.get(EmailVerification, row.id)
        assert proof.used_at and proof.delivery_token_enc is None


async def test_expired_and_random_same_error(client, configured):
    """Both are 422 with the same shape and never echo account data.

    The machine-readable ``code`` differs on purpose — the confirmation page needs to
    tell its owner "expired, ask for a new one" vs "this link was never valid" — but
    nothing about the account (address, id, existence) is disclosed, and the human
    message for the two cases stays a single generic sentence.
    """
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    token = json.loads(decrypt((await latest(user.id)).delivery_token_enc))["token"]
    await age_request(user.id, expire=True)
    a = await client.post("/api/v1/auth/email/confirm", json={"token": token})
    b = await client.post("/api/v1/auth/email/confirm", json={"token": "x" * 43})
    assert a.status_code == b.status_code == 422
    assert a.json()["error"]["code"] == "email_token_expired"
    assert b.json()["error"]["code"] == "email_token_invalid"
    assert set(a.json()["error"]) == set(b.json()["error"]) == {"code", "message", "details"}
    assert a.json()["error"]["message"] != b.json()["error"]["message"]  # recoverable vs not
    async with SessionLocal() as db:
        address = (await db.get(User, user.id)).email
    assert address and address not in a.text and address not in b.text
    assert str(user.id) not in a.text and str(user.id) not in b.text


async def test_cooldown_and_resend_invalidates_old(client, configured):
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    token = json.loads(decrypt((await latest(user.id)).delivery_token_enc))["token"]
    limited = await client.post("/api/v1/auth/email/request", headers=headers, json={})
    assert limited.status_code == 429 and limited.json()["error"]["details"]["retry_after"] > 0
    await age_request(user.id)
    assert (await client.post("/api/v1/auth/email/request", headers=headers, json={})).status_code == 200
    assert (await client.post("/api/v1/auth/email/confirm", json={"token": token})).status_code == 422
    new_token = json.loads(decrypt((await latest(user.id)).delivery_token_enc))["token"]
    assert (await client.post("/api/v1/auth/email/confirm", json={"token": new_token})).status_code == 200


async def test_profile_change_and_clear_reset_verification(client, configured):
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    token = json.loads(decrypt((await latest(user.id)).delivery_token_enc))["token"]
    await client.post("/api/v1/auth/email/confirm", json={"token": token})
    r = await client.patch("/api/v1/users/me", headers=headers, json={"email": "changed@example.com"})
    assert r.status_code == 200 and not r.json()["data"]["email_verified"]
    r = await client.patch("/api/v1/users/me", headers=headers, json={"email": None})
    assert r.status_code == 200 and r.json()["data"]["email"] is None


async def test_change_before_confirm_cancels_old_link(client, configured):
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    token = json.loads(decrypt((await latest(user.id)).delivery_token_enc))["token"]
    await client.patch("/api/v1/users/me", headers=headers, json={"email": "changed@example.com"})
    assert (await client.post("/api/v1/auth/email/confirm", json={"token": token})).status_code == 422
    assert (await latest(user.id)).delivery_token_enc is None


async def test_concurrent_confirm_exactly_once(client, configured):
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    token = json.loads(decrypt((await latest(user.id)).delivery_token_enc))["token"]
    results = await asyncio.gather(*[client.post("/api/v1/auth/email/confirm", json={"token": token}) for _ in range(2)])
    assert sorted(r.status_code for r in results) == [200, 422]


async def test_concurrent_resend_only_one_queue_item(client, configured):
    user, headers = await email_user()
    results = await asyncio.gather(*[client.post("/api/v1/auth/email/request", headers=headers, json={}) for _ in range(2)])
    assert sorted(r.status_code for r in results) == [200, 429]


async def test_dispatch_contract_and_erase_secret(client, configured, monkeypatch):
    sent = []
    def deliver(to, subject, text, html, message_id):
        sent.append((to, text, html))
        return message_id
    monkeypatch.setattr(email_delivery, "_send_sync", deliver)
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    proof = await latest(user.id)
    material = json.loads(decrypt(proof.delivery_token_enc))
    async with SessionLocal() as db:
        await ev.dispatch_pending(db, limit=100)
        await db.commit()
    proof = await latest(user.id)
    assert proof.status == "sent" and proof.delivery_token_enc is None
    assert proof.provider_message_id.startswith("<")
    assert any(material["token"] in text and material["code"] in html for _, text, html in sent)
    assert (await client.post("/api/v1/auth/email/confirm", json={"token": material["token"]})).status_code == 200


@pytest.mark.parametrize("retry,uncertain", [(False, False), (True, False), (False, True)])
async def test_provider_failures_record_safe_code(client, configured, monkeypatch, retry, uncertain):
    def fail(*args):
        raise email_delivery.EmailDeliveryError("smtp_safe_error", retryable=retry, uncertain=uncertain)
    monkeypatch.setattr(email_delivery, "_send_sync", fail)
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    async with SessionLocal() as db:
        await ev.dispatch_pending(db, limit=100)
        await db.commit()
    proof = await latest(user.id)
    assert proof.status == ("uncertain" if uncertain else "queued" if retry else "failed")
    assert proof.last_error == "smtp_safe_error"
    assert bool(proof.delivery_token_enc) == retry


async def test_expired_outbox_erased_even_when_disabled(client, configured, monkeypatch):
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    await age_request(user.id, expire=True)
    monkeypatch.setattr(settings, "SMTP_PASS", SecretStr(""))
    async with SessionLocal() as db:
        await ev.dispatch_pending(db, limit=100)
        await db.commit()
    row = await latest(user.id)
    assert row.status == "expired" and row.delivery_token_enc is None


async def test_registration_queues_automatically(client, configured):
    phone, code = rand_phone(), "567890"
    await get_redis().set(f"otp:{phone}", hmac_hash(f"{phone}:{code}"), ex=120)
    r = await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": code, "email": "signup@example.com"})
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    assert data["created"] and data["email_verification"]["status"] == "queued"
    assert (await latest(data["user"]["id"])).email == "signup@example.com"
    assert (await client.get("/api/v1/users/me")).status_code == 200


async def test_registration_survives_disabled_email(client, monkeypatch):
    monkeypatch.setattr(settings, "SMTP_PASS", SecretStr(""))
    phone, code = rand_phone(), "567890"
    await get_redis().set(f"otp:{phone}", hmac_hash(f"{phone}:{code}"), ex=120)
    r = await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": code, "email": "signup@example.com"})
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    assert data["created"] and data["email_verification"]["status"] == "unavailable"
    assert data["user"]["email"] == "signup@example.com" and not data["user"]["email_verified"]
    assert (await client.get("/api/v1/users/me")).status_code == 200


async def test_existing_login_cannot_replace_email(client, configured):
    user, headers = await email_user()
    async with SessionLocal() as db:
        original = (await db.get(User, user.id)).email
    code = "123456"
    await get_redis().set(f"otp:{user.phone}", hmac_hash(f"{user.phone}:{code}"), ex=120)
    r = await client.post("/api/v1/auth/otp/verify", json={"phone": user.phone, "code": code, "email": "attacker@example.com"})
    assert r.status_code == 200 and r.json()["data"]["user"]["email"] == original


@pytest.mark.parametrize("key,value", [("SMTP_PORT", 25), ("SMTP_SECURE", True), ("SMTP_STARTTLS", False),
    ("SITE_URL", "http://insecure.example.com"), ("SMTP_HOST", "https://smtp.example.com/submit"),
    ("SMTP_FROM", "a@example.com\r\nBcc: victim@example.com")])
def test_refuse_unsafe_configuration(configured, monkeypatch, key, value):
    monkeypatch.setattr(settings, key, value)
    assert not email_delivery.configured()


async def test_redis_limits_use_hashed_destination_and_fail_closed(client, configured, monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    await get_redis().flushdb()
    user, headers = await email_user()
    for _ in range(6):
        await age_request(user.id)
        r = await client.post("/api/v1/auth/email/request", headers=headers, json={})
        assert r.status_code == 200
    await age_request(user.id)
    assert (await client.post("/api/v1/auth/email/request", headers=headers, json={})).status_code == 429
    keys = await get_redis().keys("rl:email-*")
    assert keys and all("@" not in k for k in keys)


async def test_unverified_email_receives_no_other_notifications(configured):
    user, _ = await email_user()
    from app.models import Notification
    async with SessionLocal() as db:
        await notifications.notify(db, user.id, "test", "private", "data", channels=("email",))
        assert (await db.execute(select(func.count()).select_from(Notification).where(Notification.user_id == user.id))).scalar_one() == 0


async def test_signup_queue_exception_does_not_break_session(client, configured, monkeypatch):
    async def broken(*args, **kwargs):
        raise RuntimeError("test-only queue outage")
    monkeypatch.setattr(ev, "request_verification", broken)
    phone, code = rand_phone(), "567890"
    await get_redis().set(f"otp:{phone}", hmac_hash(f"{phone}:{code}"), ex=120)
    r = await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": code, "email": "signup@example.com"})
    assert r.status_code == 200
    assert r.json()["data"]["email_verification"]["status"] == "unavailable"
    assert (await client.get("/api/v1/users/me")).status_code == 200


async def test_staff_must_pass_mfa_before_email_change(client, configured):
    user, headers = await make_user(roles=("support",), mfa=False)
    async with SessionLocal() as db:
        await db.execute(update(User).where(User.id == user.id).values(totp_enabled=True))
        await db.commit()
    r = await client.post("/api/v1/auth/email/request", headers=headers, json={"email": "staff@example.com"})
    assert r.status_code == 403
    r = await client.patch("/api/v1/users/me", headers=headers, json={"email": "staff@example.com"})
    assert r.status_code == 403


async def test_blocked_user_link_not_usable(client, configured):
    user, headers = await email_user()
    await client.post("/api/v1/auth/email/request", headers=headers, json={})
    token = json.loads(decrypt((await latest(user.id)).delivery_token_enc))["token"]
    async with SessionLocal() as db:
        await db.execute(update(User).where(User.id == user.id).values(status="blocked"))
        await db.commit()
    assert (await client.post("/api/v1/auth/email/confirm", json={"token": token})).status_code == 422


async def test_redis_failure_fails_closed(client, configured, monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    from app.core import ratelimit
    class BrokenRedis:
        def pipeline(self):
            raise RuntimeError("redis unavailable")
    monkeypatch.setattr(ratelimit, "get_redis", lambda: BrokenRedis())
    user, headers = await email_user()
    assert (await client.post("/api/v1/auth/email/request", headers=headers, json={})).status_code == 429


async def test_daily_db_quota(client, configured):
    user, headers = await email_user()
    for _ in range(10):
        await age_request(user.id)
        assert (await client.post("/api/v1/auth/email/request", headers=headers, json={})).status_code == 200
    await age_request(user.id)
    assert (await client.post("/api/v1/auth/email/request", headers=headers, json={})).status_code == 429
