import uuid

import pyotp
from sqlalchemy import select, text

from app.core.database import SessionLocal
from app.models import User
from tests.conftest import make_product, make_user


async def test_health(client):
    r = await client.get("/health")
    d = r.json()["data"]
    assert d["services"]["database"]["status"] == "ok" and d["services"]["redis"]["status"] == "ok"
    assert d["services"]["features"]["zarinpal"] is False  # no credentials -> transparently disabled


async def test_otp_login_flow_and_cookie_csrf(client, monkeypatch):
    from app.services import auth as auth_service
    monkeypatch.setattr(auth_service, "random_digits", lambda n=6: "123456")
    phone = "0912" + str(uuid.uuid4().int)[:7]
    r = await client.post("/api/v1/auth/otp/request", json={"phone": phone.replace("0", "+98", 1)})
    assert r.status_code == 200 and r.json()["data"]["sent_via"] == "dev_log"
    r = await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": "000000"})
    assert r.status_code == 401
    r = await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": "۱۲۳۴۵۶"})  # Persian digits accepted
    assert r.status_code == 200, r.text
    assert "jb_session" in r.cookies and "jb_csrf" in r.cookies
    assert r.json()["data"]["user"]["phone"] == phone
    # replay of a used OTP fails
    assert (await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": "123456"})).status_code == 401
    me = await client.get("/api/v1/users/me")
    assert me.status_code == 200
    # cookie-authenticated mutation without CSRF header is rejected
    r = await client.patch("/api/v1/users/me", json={"full_name": "x"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf_failed"
    r = await client.patch("/api/v1/users/me", json={"full_name": "علی"}, headers={"X-CSRF-Token": client.cookies["jb_csrf"]})
    assert r.status_code == 200
    r = await client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": client.cookies["jb_csrf"]})
    assert r.status_code == 200
    client.cookies.clear()


async def test_otp_bruteforce_lock(client, monkeypatch):
    from app.services import auth as auth_service
    monkeypatch.setattr(auth_service, "random_digits", lambda n=6: "654321")
    phone = "0913" + str(uuid.uuid4().int)[:7]
    await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    for _ in range(5):
        await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": "111111"})
    r = await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": "654321"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "otp_locked"


async def test_invalid_phone(client):
    r = await client.post("/api/v1/auth/otp/request", json={"phone": "12345678901"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_phone"


async def test_rbac_and_mfa(client):
    user, h = await make_user()
    assert (await client.get("/api/v1/admin/dashboard", headers=h)).status_code == 403
    support, sh = await make_user(roles=("support",))
    assert (await client.get("/api/v1/admin/dashboard", headers=sh)).status_code == 200
    assert (await client.get("/api/v1/admin/products", headers=sh)).status_code == 403
    assert (await client.get("/api/v1/admin/finance/reports/payments", headers=sh)).status_code == 403
    nomfa, nh = await make_user(roles=("admin",), mfa=False)
    r = await client.get("/api/v1/admin/dashboard", headers=nh)
    assert r.status_code == 403 and r.json()["error"]["code"] == "mfa_setup_required"
    # enroll TOTP and pass MFA
    setup = (await client.post("/api/v1/auth/mfa/setup", headers=nh)).json()["data"]
    code = pyotp.TOTP(setup["secret"]).now()
    assert (await client.post("/api/v1/auth/mfa/enable", json={"code": code}, headers=nh)).status_code == 200
    assert (await client.get("/api/v1/admin/dashboard", headers=nh)).status_code == 200
    async with SessionLocal() as db:
        enc = (await db.execute(select(User.totp_secret_enc).where(User.id == nomfa.id))).scalar_one()
    assert setup["secret"] not in enc  # stored encrypted


async def test_role_change_only_by_owner(client):
    admin, ah = await make_user(roles=("admin",))
    owner, oh = await make_user(roles=("owner",))
    target, _ = await make_user()
    assert (await client.put(f"/api/v1/admin/users/{target.id}/roles", json={"roles": ["support"]}, headers=ah)).status_code == 403
    assert (await client.put(f"/api/v1/admin/users/{target.id}/roles", json={"roles": ["support"]}, headers=oh)).status_code == 200
    logs = (await client.get("/api/v1/admin/audit-logs?entity_type=user", headers=oh)).json()["data"]
    assert any(l["action"] == "user.roles" and l["entity_id"] == str(target.id) for l in logs)


async def test_blocked_user_sessions_revoked(client):
    admin, ah = await make_user(roles=("admin",))
    user, h = await make_user()
    assert (await client.post(f"/api/v1/admin/users/{user.id}/block", json={"reason": "تقلب"}, headers=ah)).status_code == 200
    assert (await client.get("/api/v1/users/me", headers=h)).status_code == 401


async def test_public_api_never_leaks_cost(client):
    from decimal import Decimal
    p = await make_product(cost_price=Decimal("7.77"), cost_currency="USD", fixed_price=Decimal("999000"))
    d = (await client.get(f"/api/v1/products/{p.slug}")).json()["data"]
    flat = str(d)
    assert "7.77" not in flat and "cost" not in flat


async def test_upload_type_is_sniffed(client):
    admin, ah = await make_user(roles=("product_operator",))
    p = await make_product()
    bad = await client.post(f"/api/v1/admin/products/{p.id}/images", headers=ah,
                            files={"file": ("x.png", b"<?php system($_GET['c']); ?>", "image/png")})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "file_type"
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    good = await client.post(f"/api/v1/admin/products/{p.id}/images", headers=ah, files={"file": ("a.png", png, "image/png")})
    assert good.status_code == 200
    r = await client.get(good.json()["data"]["url"])
    assert r.status_code == 200


async def test_bot_endpoints_require_secret_and_linking(client):
    r = await client.post("/api/v1/bot/session", json={"external_id": "111"}, headers={"X-Bot-Token": "wrong", "X-Bot-Platform": "telegram"})
    assert r.status_code == 401
    bh = {"X-Bot-Token": "test-bot-token-test-bot-token-0123456789", "X-Bot-Platform": "telegram"}
    ext = str(uuid.uuid4().int)[:9]
    r = await client.post("/api/v1/bot/session", json={"external_id": ext, "chat_id": ext, "username": "ali"}, headers=bh)
    assert r.status_code == 200 and r.json()["data"]["has_phone"] is False
    # same numeric id on Bale is a different identity
    r2 = await client.post("/api/v1/bot/session", json={"external_id": ext}, headers={**bh, "X-Bot-Platform": "bale"})
    assert r2.json()["data"]["user_id"] != r.json()["data"]["user_id"]
    web_user, wh = await make_user()
    code = (await client.post("/api/v1/users/me/link-code", headers=wh)).json()["data"]["code"]
    r = await client.post("/api/v1/bot/link", json={"external_id": ext, "code": code}, headers=bh)
    assert r.status_code == 200 and r.json()["data"]["user_id"] == web_user.id
    assert (await client.post("/api/v1/bot/link", json={"external_id": ext, "code": code}, headers=bh)).status_code == 422  # one-time
    r = await client.post("/api/v1/bot/session", json={"external_id": ext}, headers=bh)
    assert r.json()["data"]["user_id"] == web_user.id
    me = (await client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {r.json()['data']['token']}"})).json()["data"]
    assert me["identities"][0]["platform"] == "telegram"


async def test_tickets_flow(client):
    user, h = await make_user()
    support, sh = await make_user(roles=("support",))
    r = await client.post("/api/v1/tickets", data={"subject": "مشکل پرداخت", "body": "مبلغ کسر شد ولی سفارش ثبت نشد", "category": "payment"}, headers=h,
                          files={"attachment": ("r.pdf", b"%PDF-1.4 test", "application/pdf")})
    assert r.status_code == 200, r.text
    number = r.json()["data"]["number"]
    r = await client.post(f"/api/v1/admin/tickets/{number}/reply", data={"body": "در حال بررسی هستیم"}, headers=sh)
    assert r.json()["data"]["status"] == "answered"
    await client.post(f"/api/v1/admin/tickets/{number}/reply", data={"body": "یادداشت داخلی", "internal": "true"}, headers=sh)
    d = (await client.get(f"/api/v1/tickets/{number}", headers=h)).json()["data"]
    assert len(d["messages"]) == 2  # internal note hidden from customer
    att = d["messages"][0]["attachment"]
    other, oh = await make_user()
    assert (await client.get(f"/api/v1/tickets/{number}/attachments/{att['id']}", headers=oh)).status_code == 404
    assert (await client.get(f"/api/v1/tickets/{number}/attachments/{att['id']}", headers=h)).status_code == 200
    assert (await client.post(f"/api/v1/tickets/{number}/rate", json={"rating": 5}, headers=h)).status_code == 200
    n = (await client.get("/api/v1/notifications", headers=h)).json()
    assert n["meta"]["unread"] >= 1


async def test_reports_export(client):
    fin, fh = await make_user(roles=("finance_manager",))
    for kind in ("payments", "orders", "profit", "topups", "refunds", "wallet_liabilities"):
        r = await client.get(f"/api/v1/admin/finance/reports/{kind}", headers=fh)
        assert r.status_code == 200, (kind, r.text)
    r = await client.get("/api/v1/admin/finance/reports/orders?format=csv", headers=fh)
    assert r.headers["content-type"].startswith("text/csv")
    r = await client.get("/api/v1/admin/finance/reports/orders?format=xlsx", headers=fh)
    assert r.content[:2] == b"PK"
    r = await client.get("/api/v1/admin/finance/ledger-summary", headers=fh)
    assert r.json()["data"]["trial_balance"] == "0"
