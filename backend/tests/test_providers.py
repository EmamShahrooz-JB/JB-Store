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
        return (await db.execute(select(ProviderProduct.id).where(ProviderProduct.external_id == "p-100"))).scalar_one()


async def buy(client, h, pid):
    await client.post("/api/v1/cart/items", json={"product_id": pid}, headers=h)
    number = (await client.post("/api/v1/orders", json={}, headers={**h, **idem()})).json()["data"]["number"]
    r = await client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=h)
    assert r.status_code == 200, r.text
    return number


async def create_provider_product(client, ah, irmarket):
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
    assert set(irmarket.seen_keys) == {"secret-key"}  # key only in configured header


async def test_provider_order_success_delivers(client, irmarket):
    admin, ah = await make_user(roles=("admin",))
    p = await create_provider_product(client, ah, irmarket)  # rate synced from provider (USD=60000)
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
    assert irmarket.place_calls == calls_before + 1  # looked up by reference first, then placed exactly once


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
