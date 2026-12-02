from decimal import Decimal

from sqlalchemy import select, text

from app.core.database import SessionLocal
from app.models import Job, Order, OrderItem, Provider, ProviderProduct
from tests.conftest import idem, make_product, make_user, run_jobs, set_rate, trial_balance, wallet_balance


async def provider_product(client, admin_h, irmarket) -> int:
    r = await client.post("/api/v1/admin/providers/irmarket/sync", headers=admin_h)
    assert r.status_code == 200, r.text
    assert r.json()["data"]["synced"] == 2
    async with SessionLocal() as db:
        return (await db.execute(select(ProviderProduct.id).where(ProviderProduct.external_id == "100"))).scalar_one()


async def buy(client, h, pid):
    await client.post("/api/v1/cart/items", json={"product_id": pid}, headers=h)
    number = (await client.post("/api/v1/orders", json={}, headers={**h, **idem()})).json()["data"]["number"]
    r = await client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=h)
    assert r.status_code == 200, r.text
    return number


async def create_provider_product(client, ah, irmarket):
    await set_rate("USD", "60000")  # irMarket publishes no Toman rate — set in admin settings
    ppid = await provider_product(client, ah, irmarket)
    body = {"title": "گیفت کارت ۱۰ دلاری", "fulfillment_type": "provider", "provider_product_id": ppid,
            "cost_price": "10.5", "cost_currency": "USD", "profit_percent": "10"}
    r = await client.post("/api/v1/admin/products", json=body, headers=ah)
    assert r.status_code == 200, r.text
    return r.json()["data"]


async def test_sync_check_and_rates(client, irmarket):
    admin, ah = await make_user(roles=("product_operator",))
    await provider_product(client, ah, irmarket)
    r = await client.post("/api/v1/admin/providers/irmarket/check", headers=ah)
    d = r.json()["data"]
    assert d["ok"] is True and d["error"] is None and Decimal(d["balance"]) == Decimal("125.5")
    assert set(irmarket.seen_keys) == {"anb_test_key"}  # key only in the X-API-Key header


async def test_provider_order_success_delivers(client, irmarket):
    admin, ah = await make_user(roles=("admin",))
    p = await create_provider_product(client, ah, irmarket)  # USD=60000, cost 10.5$, profit 10%
    assert p["price"] == "693000"
    user, h = await make_user(balance=1_000_000)
    number = await buy(client, h, p["id"])
    await run_jobs()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "completed"
    assert "CODE-XYZ-123" in d["items"][0]["delivery"]
    async with SessionLocal() as db:
        item = (await db.execute(select(OrderItem).join(Order).where(Order.number == number))).scalar_one()
        assert "CODE-XYZ" not in (item.delivery_enc or "")  # encrypted at rest
        assert item.provider_reference.startswith(number)
    assert await trial_balance() == 0


async def test_provider_async_completion_via_polling(client, irmarket):
    admin, ah = await make_user(roles=("admin",))
    p = await create_provider_product(client, ah, irmarket)
    user, h = await make_user(balance=1_000_000)
    irmarket.mode = "pending"
    number = await buy(client, h, p["id"])
    await run_jobs()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "submitted_to_provider"
    irmarket.mode = "complete"
    async with SessionLocal() as db:
        await db.execute(text("UPDATE jobs SET run_at = now() WHERE type='check_provider_order' AND status='queued'"))
        await db.commit()
    await run_jobs()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "completed" and "LATE-CODE-1" in d["items"][0]["delivery"]


async def test_provider_rejection_fails_and_auto_refunds(client, irmarket):
    admin, ah = await make_user(roles=("admin",))
    p = await create_provider_product(client, ah, irmarket)
    user, h = await make_user(balance=693000)
    irmarket.mode = "reject"
    number = await buy(client, h, p["id"])
    assert await wallet_balance(user.id) == 0
    await run_jobs()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "refunded"
    assert await wallet_balance(user.id) == Decimal("693000")
    ad = (await client.get(f"/api/v1/admin/orders/{number}", headers=ah)).json()["data"]
    assert "out of stock" in ad["items"][0]["last_error"]
    assert [e["to"] for e in ad["events"] if e["to"]] == ["pending_payment", "paid", "processing", "failed", "refund_pending", "refunded"]
    assert await trial_balance() == 0


async def test_provider_down_retries_without_double_purchase(client, irmarket):
    admin, ah = await make_user(roles=("admin",))
    p = await create_provider_product(client, ah, irmarket)
    user, h = await make_user(balance=693000)
    irmarket.mode = "down"
    number = await buy(client, h, p["id"])
    await run_jobs()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "processing"
    async with SessionLocal() as db:
        job = (await db.execute(select(Job).where(Job.type == "fulfill_order", Job.status == "queued")
                                .order_by(Job.id.desc()))).scalars().first()
        assert job is not None and "provider unavailable" in job.last_error
        await db.execute(text("UPDATE jobs SET run_at = now() WHERE id=:i"), {"i": job.id})
        await db.commit()
    irmarket.mode = "complete"
    calls_before = irmarket.place_calls
    await run_jobs()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "completed"
    assert irmarket.place_calls == calls_before + 1 and irmarket.charges == 1


async def test_provider_down_exhausts_attempts_and_refunds(client, irmarket):
    admin, ah = await make_user(roles=("admin",))
    p = await create_provider_product(client, ah, irmarket)
    user, h = await make_user(balance=693000)
    irmarket.mode = "down"
    number = await buy(client, h, p["id"])
    for _ in range(8):
        async with SessionLocal() as db:
            await db.execute(text("UPDATE jobs SET run_at = now() WHERE status='queued'"))
            await db.commit()
        await run_jobs()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "refunded"
    assert await wallet_balance(user.id) == Decimal("693000")


async def test_provider_not_configured_is_explicit(client):
    admin, ah = await make_user(roles=("admin",))
    r = await client.post("/api/v1/admin/providers/irmarket/sync", headers=ah)
    assert r.status_code == 503 and r.json()["error"]["code"] == "provider_disabled"


# ---------------------------------------------------------------- irMarket Buyer API specifics
async def test_sync_maps_real_catalogue_and_skips_smm(client, irmarket):
    admin, ah = await make_user(roles=("product_operator",))
    await provider_product(client, ah, irmarket)
    async with SessionLocal() as db:
        rows = {r.external_id: r for r in (await db.execute(select(ProviderProduct))).scalars().all()}
    assert "1949" not in rows  # per_1000 SMM service is not sellable through the one-shot flow
    gc, gpt = rows["100"], rows["200"]
    assert gc.title == "گیفت کارت ۱۰ دلاری" and gc.cost_price == Decimal("10.5") and gc.currency == "USD" and gc.stock == 50
    assert gpt.in_stock is False and gpt.raw["requires_email"] is True and gpt.category_external_id == "AI Chatbots"


async def test_check_stores_account_info(client, irmarket):
    admin, ah = await make_user(roles=("product_operator",))
    await client.post("/api/v1/admin/providers/irmarket/check", headers=ah)
    d = (await client.get("/api/v1/admin/providers", headers=ah)).json()["data"]
    acc = next(p for p in d if p["code"] == "irmarket")["account"]
    assert acc["discount_percent"] == 12.5 and acc["lanes"] == ["accounts", "games"] and acc["key"] == "anb_test"


async def test_purchase_body_follows_contract(client, irmarket):
    admin, ah = await make_user(roles=("admin",))
    p = await create_provider_product(client, ah, irmarket)
    user, h = await make_user(balance=1_000_000)
    number = await buy(client, h, p["id"])
    await run_jobs()
    body = irmarket.bodies[-1]
    assert body["product_id"] == 100 and body["quantity"] == 1 and body["idempotency_key"].startswith(number)
    from app.providers.irmarket import IRMarketProvider
    b = IRMarketProvider.purchase_body("200", 1, "JB-1-2", {"email": "a@b.co", "رمز عبور": "x", "smm_hashtag": "#jb"})
    assert b["customer_email"] == "a@b.co" and b["customer_password"] == "x" and b["extras"] == {"smm_hashtag": "#jb"}


async def test_timeout_after_charge_never_double_charges(client, irmarket):
    admin, ah = await make_user(roles=("admin",))
    p = await create_provider_product(client, ah, irmarket)
    user, h = await make_user(balance=693000)
    irmarket.mode = "charge_then_timeout"
    number = await buy(client, h, p["id"])
    await run_jobs()
    async with SessionLocal() as db:
        await db.execute(text("UPDATE jobs SET run_at = now() WHERE status='queued'"))
        await db.commit()
    await run_jobs()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "completed" and "CODE-XYZ-123" in d["items"][0]["delivery"]
    assert irmarket.place_calls == 2 and irmarket.charges == 1  # retry with the same idempotency_key


async def test_insufficient_supplier_balance_is_retried_not_failed(client, irmarket):
    admin, ah = await make_user(roles=("admin",))
    p = await create_provider_product(client, ah, irmarket)
    user, h = await make_user(balance=693000)
    irmarket.mode = "no_balance"
    number = await buy(client, h, p["id"])
    await run_jobs()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "processing"  # admin can top up the irMarket wallet before attempts run out
    ad = (await client.get(f"/api/v1/admin/orders/{number}", headers=ah)).json()["data"]
    assert "موجودی کیف پول" in ad["items"][0]["last_error"]


async def test_webhook_register_and_signed_callback_completes_order(client, irmarket, monkeypatch):
    import hashlib
    import hmac
    import json as _json
    from app.core.config import settings
    monkeypatch.setattr(settings, "API_PUBLIC_URL", "https://shop.example")
    admin, ah = await make_user(roles=("admin",))
    r = await client.post("/api/v1/admin/providers/irmarket/webhook", headers=ah)
    assert r.status_code == 200, r.text
    assert irmarket.webhook_url == "https://shop.example/api/v1/providers/irmarket/webhook"
    async with SessionLocal() as db:
        cfg = (await db.execute(select(Provider.config).where(Provider.code == "irmarket"))).scalar_one()
        assert "whsec_test_secret" not in _json.dumps(cfg)  # stored encrypted only

    p = await create_provider_product(client, ah, irmarket)
    user, h = await make_user(balance=1_000_000)
    irmarket.mode = "pending"
    number = await buy(client, h, p["id"])
    await run_jobs()
    assert (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]["status"] == "submitted_to_provider"

    irmarket.mode = "complete"
    oid = max(irmarket.orders)
    payload = _json.dumps({"event": "order.updated", "reason": "delivered", "order_id": oid, "status": "delivered",
                           "accounts": ["FORGED-IN-PAYLOAD"]}).encode()
    bad = await client.post("/api/v1/providers/irmarket/webhook", content=payload, headers={"X-Signature": "00" * 32})
    assert bad.status_code == 401
    sig = hmac.new(b"whsec_test_secret", payload, hashlib.sha256).hexdigest()
    ok = await client.post("/api/v1/providers/irmarket/webhook", content=payload, headers={"X-Signature": sig})
    assert ok.status_code == 200, ok.text
    await run_jobs()  # the verified webhook schedules an immediate poll — no waiting for the 60 s timer
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "completed"
    assert "LATE-CODE-1" in d["items"][0]["delivery"] and "FORGED" not in d["items"][0]["delivery"]  # payload never trusted

    r = await client.delete("/api/v1/admin/providers/irmarket/webhook", headers=ah)
    assert r.json()["data"]["removed"] is True and irmarket.webhook_url is None


async def test_webhook_rejected_without_registration(client, irmarket):
    r = await client.post("/api/v1/providers/irmarket/webhook", content=b'{"order_id": 1}', headers={"X-Signature": "ab"})
    assert r.status_code == 401
