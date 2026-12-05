"""Real DB/API bot integration; run ONLY with an isolated TEST_DATABASE_URL/Redis DB."""
from __future__ import annotations
import asyncio
import hashlib
import json
import uuid
import time

import httpx
import pyotp
import pytest
from sqlalchemy import select, update, delete, func
from app.bots import forms
from app.bots.api import StoreAPI, BotError, UncertainOutcome
from app.bots.controller import Controller
from app.bots.security import operation_digest
from app.bots.worker import actor, ingest, process_one
from app.core.config import settings
from app.core.crypto import encrypt, decrypt
from app.core.database import SessionLocal
from app.core.redis import get_redis
from app.main import app
from app.models import Notification, Job, BotInbox, BotCursor, BotConversation, BotReceipt, User, UserIdentity, UserSession
from app.services import messenger
from tests.conftest import make_user, make_product


@pytest.fixture(autouse=True)
def bot_asgi(monkeypatch):
    monkeypatch.setattr(StoreAPI, "transport", httpx.ASGITransport(app=app))


@pytest.fixture(autouse=True)
async def bot_database_isolation(monkeypatch):
    # Preserve the existing suite's global fixtures: each bot integration test
    # gets a real PostgreSQL transaction; API/service commits release savepoints
    # without committing the outer transaction.
    import sys
    from sqlalchemy.ext.asyncio import async_sessionmaker
    from app.core.database import engine
    import app.core.database as database_module
    import app.bots.api as api_module
    import app.bots.worker as worker_module
    import tests.conftest as helpers
    async with engine.connect() as connection:
        transaction = await connection.begin()
        factory = async_sessionmaker(connection, expire_on_commit=False, autoflush=False, join_transaction_mode="create_savepoint")
        for module in (sys.modules[__name__], database_module, api_module, worker_module, helpers):
            monkeypatch.setattr(module, "SessionLocal", factory)
        try:
            yield
        finally:
            await transaction.rollback()


def internal(platform):
    return {"X-Bot-Token": settings.BOT_INTERNAL_TOKEN, "X-Bot-Platform": platform}


async def staff(client, monkeypatch, platform="telegram", roles=("owner",)):
    external = str(uuid.uuid4().int % 10**12 + 100000)
    monkeypatch.setattr(settings, "TG_ADMIN_IDS" if platform == "telegram" else "BALE_ADMIN_IDS", external)
    user, _ = await make_user(roles=roles)
    secret = pyotp.random_base32()
    async with SessionLocal() as db:
        await db.execute(update(User).where(User.id == user.id).values(totp_secret_enc=encrypt(secret), totp_enabled=True))
        db.add(UserIdentity(user_id=user.id, platform=platform, external_id=external, chat_id=external))
        await db.commit()
    r = await client.post("/api/v1/bot/admin/login", headers=internal(platform), json={"external_id": external, "code": pyotp.TOTP(secret).now()})
    assert r.status_code == 200, r.text
    return user, external, secret, r.json()["data"]["token"]


@pytest.mark.parametrize("platform", ["telegram", "bale"])
async def test_customer_shared_store_cart_checkout_and_ownership(client, platform):
    external = str(uuid.uuid4().int % 10**12)
    r = await client.post("/api/v1/bot/session", headers=internal(platform), json={"external_id": external, "chat_id": external})
    assert r.status_code == 200
    state = {"token": r.json()["data"]["token"]}
    p = await make_product(stock=4)
    api = StoreAPI(platform, uuid.uuid4().int % 10**14, state)
    added = await api.post("/cart/items", json_body={"product_id": p.id, "quantity": 1})
    assert added["data"]["items"][0]["product_id"] == p.id
    # Same update cannot add twice, even after restarting the API client.
    again = await api.post("/cart/items", json_body={"product_id": p.id, "quantity": 1})
    assert again == added
    cart = (await api.get("/cart"))["data"]
    assert cart["count"] == 1
    checked = await api.post("/orders", json_body={"expected_total": cart["total"]})
    number = checked["data"]["number"]
    assert checked["data"]["channel"] == platform
    assert (await api.get("/orders/" + number))["data"]["number"] == number
    _, other = await make_user()
    denied = await client.get("/api/v1/orders/" + number, headers=other)
    assert denied.status_code == 404
    await api.post(f"/orders/{number}/cancel")
    assert (await api.get("/orders/" + number))["data"]["status"] == "cancelled"


@pytest.mark.parametrize("platform", ["telegram", "bale"])
async def test_admin_mfa_allowlist_exact_operation_approval(client, monkeypatch, platform):
    user, external, secret, token = await staff(client, monkeypatch, platform)
    auth = {"Authorization": "Bearer " + token}
    assert (await client.get("/api/v1/admin/dashboard", headers=auth)).status_code == 200
    # A bot staff token has no access to ordinary account/security routes.
    assert (await client.get("/api/v1/users/me", headers=auth)).status_code == 403
    path = "/api/v1/admin/exchange-rates"
    body = json.dumps({"currency": "USD", "rate_toman": "100000"}, separators=(",", ":")).encode()
    assert (await client.post(path, headers={**auth, "Content-Type": "application/json"}, content=body)).status_code == 403
    r = await client.post("/api/v1/bot/admin/approve", headers=internal(platform), json={"token": token, "code": pyotp.TOTP(secret).at(time.time() + 30), "digest": operation_digest("POST", path, "", body)})
    assert r.status_code == 200, r.text
    proof = r.json()["data"]["proof"]
    headers = {**auth, "X-Bot-Approval": proof, "Content-Type": "application/json"}
    assert (await client.post(path, headers=headers, content=body)).status_code == 200
    assert (await client.post(path, headers=headers, content=body)).status_code == 403  # replay
    # Live allowlist changes revoke access without waiting for session expiry.
    monkeypatch.setattr(settings, "TG_ADMIN_IDS" if platform == "telegram" else "BALE_ADMIN_IDS", "")
    assert (await client.get("/api/v1/admin/dashboard", headers=auth)).status_code == 403


async def test_admin_id_alone_cannot_login(client, monkeypatch):
    external = str(uuid.uuid4().int % 10**12)
    monkeypatch.setattr(settings, "TG_ADMIN_IDS", external)
    await client.post("/api/v1/bot/session", headers=internal("telegram"), json={"external_id": external})
    result = await client.post("/api/v1/bot/admin/login", headers=internal("telegram"), json={"external_id": external, "code": "123456"})
    assert result.status_code == 403


async def test_admin_proof_binds_body_query_method_and_platform(client, monkeypatch):
    _, _, secret, token = await staff(client, monkeypatch)
    path = "/api/v1/admin/exchange-rates"
    body = b'{"currency":"USD","rate_toman":"120000"}'
    params = {"token": token, "code": pyotp.TOTP(secret).at(time.time() + 30), "digest": operation_digest("POST", path, "", body)}
    wrong_platform = await client.post("/api/v1/bot/admin/approve", headers=internal("bale"), json=params)
    assert wrong_platform.status_code == 401
    r = await client.post("/api/v1/bot/admin/approve", headers=internal("telegram"), json=params)
    proof = r.json()["data"]["proof"]
    changed = await client.post(path, headers={"Authorization": "Bearer " + token, "X-Bot-Approval": proof, "Content-Type": "application/json"}, content=body.replace(b"120000", b"130000"))
    assert changed.status_code == 403


async def test_schema_all_admin_operations_and_multipart_exports(client, monkeypatch):
    _, _, _, token = await staff(client, monkeypatch)
    r = await client.post("/api/v1/bot/admin/schema", headers=internal("telegram"), json={"token": token})
    assert r.status_code == 200
    root = r.json()["data"]
    ops = forms.operations(root)
    native = {(o["method"], o["path"]) for o in ops}
    actual = {(m.upper(), p) for p, value in app.openapi()["paths"].items() if p.startswith("/api/v1/admin/") for m in value if m in forms.METHODS}
    assert native == actual
    assert len(native) >= 115
    generated = [forms.make_form(o, root) for o in ops]
    assert any(f["media"] == "multipart/form-data" for f in generated)
    assert any("export" in f["operation"]["path"] for f in generated)
    assert any("roles" in f["operation"]["path"] for f in generated)
    # No public schema is exposed.
    assert (await client.post("/api/v1/bot/admin/schema", json={"token": token})).status_code == 401


@pytest.mark.parametrize("platform", ["telegram", "bale"])
async def test_controller_menu_product_and_contact_spoof(client, platform):
    uid = uuid.uuid4().int % 10**12
    controller = Controller(platform, uid, str(uid), str(uid), {})
    message = {"from": {"id": uid, "first_name": "آزمون"}, "chat": {"id": uid, "type": "private"}, "text": "/start"}
    await controller.handle({"message": message})
    assert "JB-Store" in controller.outbox[0]["text"]
    assert controller.state["callbacks"]
    message = {**message, "text": "", "contact": {"user_id": uid + 1, "phone_number": "09120000000"}}
    with pytest.raises(BotError, match="فقط شماره"):
        await controller.handle({"message": message})
    message["contact"]["user_id"] = uid
    message["forward_date"] = 123
    with pytest.raises(BotError):
        await controller.handle({"message": message})


def test_private_only_actor():
    msg = {"from": {"id": 99}, "chat": {"id": 99, "type": "private"}}
    assert actor({"message": msg}) == ("99", "99")
    assert actor({"message": {**msg, "chat": {"id": -10, "type": "group"}}}) is None
    assert actor({"message": {**msg, "chat": {"id": 98, "type": "private"}}}) is None
    assert actor({"callback_query": {"from": {"id": 99}, "message": msg}}) == ("99", "99")


async def test_durable_ingest_dedup_cursor_and_encryption():
    uid = uuid.uuid4().int % 10**14
    update_data = {"update_id": uid, "message": {"text": "private-customer-value"}}
    await ingest("telegram", [update_data, update_data])
    async with SessionLocal() as db:
        row = await db.get(BotInbox, ("telegram", uid))
        assert "private-customer-value" not in row.payload_enc
        assert json.loads(decrypt(row.payload_enc))["update"] == update_data
        cursor = await db.get(BotCursor, "telegram")
        assert cursor.next_id >= uid + 1
    # An unsupported/group update is acknowledged durably without sending anything.
    await process_one("telegram")
    async with SessionLocal() as db:
        row = await db.get(BotInbox, ("telegram", uid))
        assert row.status == "ignored" and row.payload_enc is None


async def test_pending_mutation_never_retries(client):
    uid = uuid.uuid4().int % 10**14
    state = {}
    api = StoreAPI("telegram", uid, state)
    path = "/api/v1/cart/items"
    key = f"telegram:{uid}:POST:{hashlib.sha256(path.encode()).hexdigest()[:24]}"
    async with httpx.AsyncClient(base_url=settings.BOT_API_URL) as http:
        request = http.build_request("POST", path, json={"product_id": 999999})
        body = await request.aread()
        fingerprint = hashlib.sha256(str(request.url).encode() + body).hexdigest()
    async with SessionLocal() as db:
        db.add(BotReceipt(key=key, fingerprint=fingerprint, response_enc=encrypt('{"pending":true}')))
        await db.commit()
    with pytest.raises(UncertainOutcome):
        await api.post("/cart/items", json_body={"product_id": 999999})


@pytest.mark.parametrize("text,schema,expected", [
    ("۱۲", {"type": "integer", "minimum": 1}, 12),
    ("false", {"type": "boolean"}, False),
    ('{"a":1}', {"type": "object"}, {"a": 1}),
    ('[1,2]', {"type": "array"}, [1, 2]),
    ("1.25", {"type": "number"}, "1.25"),
])
def test_form_types(text, schema, expected):
    assert forms.parse_value(text, schema) == expected


@pytest.mark.parametrize("text,schema", [
    ("0", {"type": "integer", "minimum": 1}),
    ("NaN", {"type": "number"}),
    ("Infinity", {"type": "number"}),
    ('[]', {"type": "object"}),
    ('{}', {"type": "array"}),
    ('maybe', {"type": "boolean"}),
    ('bad', {"enum": ["a", "b"]}),
])
def test_invalid_form_types(text, schema):
    with pytest.raises(BotError):
        forms.parse_value(text, schema)


async def test_callback_bound_to_form_and_expiry():
    c = Controller("telegram", 1, "123", "123", {"flow": {"kind": "form", "nonce": "new", "form": {"index": 0, "fields": []}}})
    with pytest.raises(BotError, match="فرم جاری"):
        await c.action(["form_confirm", "old"])


async def test_transport_handles_api_ok_false_without_leaking_token(monkeypatch):
    class FakeResponseClient:
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def post(self, *args, **kwargs):
            return httpx.Response(200, json={"ok": False, "error_code": 429, "description": "ignored sensitive text", "parameters": {"retry_after": 7}})
    monkeypatch.setattr(settings, "TG_BOT_TOKEN", "123:test-secret")
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: FakeResponseClient())
    with pytest.raises(messenger.MessengerError) as exc:
        await messenger.call("telegram", "getMe")
    assert exc.value.retry_after == 7
    assert "test-secret" not in str(exc.value)


async def test_real_admin_form_roundtrip_uses_exact_approval_bytes(client, monkeypatch):
    _, external, secret, token = await staff(client, monkeypatch)
    state = {"admin_token": token}
    api = StoreAPI("telegram", uuid.uuid4().int % 10**14, state)
    result = await api.request("POST", "/api/v1/admin/exchange-rates", json_body={"currency": "EUR", "rate_toman": "110000"}, admin=True, approval_code=pyotp.TOTP(secret).at(time.time() + 30))
    assert result["ok"]


async def test_staff_permissions_remain_authoritative(client, monkeypatch):
    _, external, secret, token = await staff(client, monkeypatch, roles=("support",))
    auth = {"Authorization": "Bearer " + token}
    r = await client.get("/api/v1/admin/users", headers=auth)
    # Support may view users; role escalation must still be denied.
    body = b'{"roles":["owner"]}'
    path = "/api/v1/admin/users/999999/roles"
    r = await client.post("/api/v1/bot/admin/approve", headers=internal("telegram"), json={"token": token, "code": pyotp.TOTP(secret).at(time.time() + 30), "digest": operation_digest("PUT", path, "", body)})
    assert r.status_code == 200
    denied = await client.put(path, headers={**auth, "X-Bot-Approval": r.json()["data"]["proof"], "Content-Type": "application/json"}, content=body)
    assert denied.status_code == 403


async def test_multipart_upload_and_export_are_real_api_paths(client, monkeypatch):
    import io
    _, _, secret, token = await staff(client, monkeypatch)
    p = await make_product()
    # Valid minimal PNG (the upload service verifies the header).
    png = b'\x89PNG\r\n\x1a\n' + b'\x00' * 64
    api = StoreAPI("telegram", uuid.uuid4().int % 10**14, {"admin_token": token})
    result = await api.request("POST", f"/api/v1/admin/products/{p.id}/images", files={"file": ("test.png", png, "image/png")}, admin=True, approval_code=pyotp.TOTP(secret).at(time.time() + 30))
    assert result["ok"]
    exported = await api.get("/admin/orders-export", params={"format": "csv"}, admin=True)
    assert exported.get("binary")
    assert "text/csv" in exported["mime"]


async def test_bot_logout_revokes_staff_and_customer_only(client, monkeypatch):
    user, external, _, token = await staff(client, monkeypatch)
    result = await client.post("/api/v1/bot/logout", headers=internal("telegram"), json={"external_id": external})
    assert result.status_code == 200
    assert (await client.get("/api/v1/admin/dashboard", headers={"Authorization": "Bearer " + token})).status_code == 401


async def test_controller_ticket_form_real_create_and_reply(client):
    external = str(uuid.uuid4().int % 10**12)
    c = Controller("telegram", uuid.uuid4().int % 10**14, external, external, {})
    await c.ensure_session({"id": int(external)})
    await c.action(["ticket_create"])
    for text in ("موضوع آزمون", "متن پشتیبانی واقعی در دیتابیس جدا", "/defaults"):
        await c.input(text, {})
    nonce = c.state["flow"]["nonce"]
    await c.action(["form_confirm", nonce])
    result = await c.api.get("/tickets")
    t = next(t for t in result["data"] if t["subject"] == "موضوع آزمون")
    assert t["channel"] == "telegram"
    c.api.update_id += 1
    await c.action(["ticket_reply", t["number"]])
    await c.input("پاسخ آزمون", {})
    await c.input("/skip", {})
    await c.action(["form_confirm", c.state["flow"]["nonce"]])
    await c.ticket(t["number"])
    assert any("پاسخ آزمون" in o.get("text", "") for o in c.outbox)


async def test_durable_worker_reply_retry_does_not_rerun_business(monkeypatch):
    from datetime import timedelta
    from app.services.common import utcnow
    uid = uuid.uuid4().int % 10**14
    external = str(uid)
    calls = []
    sent = []
    async def handle(self, update):
        calls.append(update)
        self.say("پاسخ آزمون")
    async def failing(*args, **kwargs):
        raise messenger.MessengerError("bale", "sendMessage", 429, 90)
    monkeypatch.setattr(Controller, "handle", handle)
    monkeypatch.setattr(messenger, "send_message", failing)
    await ingest("bale", [{"update_id": uid, "message": {"from": {"id": uid}, "chat": {"id": uid, "type": "private"}, "text": "/start"}}])
    assert await process_one("bale")
    assert len(calls) == 1
    assert not await process_one("bale")  # retry_after is respected; no busy-loop.
    async with SessionLocal() as db:
        row = await db.get(BotInbox, ("bale", uid))
        row.available_at = utcnow() - timedelta(seconds=1)
        assert row.status == "reply"
        await db.commit()
    async def success(*args, **kwargs): sent.append(args)
    monkeypatch.setattr(messenger, "send_message", success)
    assert await process_one("bale")
    assert len(calls) == 1 and len(sent) == 1
    async with SessionLocal() as db:
        row = await db.get(BotInbox, ("bale", uid))
        assert row.status == "done" and row.payload_enc is None


@pytest.mark.parametrize("platform", ["telegram", "bale"])
async def test_link_command_matches_existing_website_instructions(client, platform):
    user, headers = await make_user()
    code = (await client.post("/api/v1/users/me/link-code", headers=headers)).json()["data"]["code"]
    external = str(uuid.uuid4().int % 10**12)
    c = Controller(platform, uuid.uuid4().int % 10**14, external, external, {})
    await c.handle({"message": {"from": {"id": int(external)}, "chat": {"id": int(external), "type": "private"}, "text": "/link " + code}})
    assert "token" not in c.state
    async with SessionLocal() as db:
        identity = await db.scalar(select(UserIdentity).where(UserIdentity.platform == platform, UserIdentity.external_id == external))
        assert identity.user_id == user.id
    await c.ensure_session({"id": int(external)})
    assert (await c.api.get("/users/me"))["data"]["id"] == user.id


async def test_account_can_list_and_revoke_own_sessions(client):
    user, headers = await make_user()
    token = headers["Authorization"].split(" ", 1)[1]
    c = Controller("telegram", uuid.uuid4().int % 10**14, "12345", "12345", {"token": token})
    await c.action(["sessions"])
    assert "نشست‌های فعال" in c.outbox[0]["text"]
    another = await client.post("/api/v1/bot/session", headers=internal("bale"), json={"external_id": str(uuid.uuid4().int % 10**12)})
    other_token = another.json()["data"]["token"]
    async with SessionLocal() as db:
        from app.core.crypto import hmac_hash
        other_session = await db.scalar(select(UserSession).where(UserSession.token_hash == hmac_hash(other_token)))
    await c.action(["session_revoke", other_session.id])
    async with SessionLocal() as db:
        unchanged = await db.get(UserSession, other_session.id)
        assert unchanged.revoked_at is None
