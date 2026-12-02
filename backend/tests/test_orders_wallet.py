import asyncio
import uuid
from decimal import Decimal

from sqlalchemy import select, text

from app.core.database import SessionLocal
from app.models import Order, Product
from tests.conftest import idem, make_product, make_user, run_jobs, trial_balance, wallet_balance


async def add(client, h, pid, qty=1):
    r = await client.post("/api/v1/cart/items", json={"product_id": pid, "quantity": qty}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()["data"]


async def test_full_wallet_purchase_manual_delivery(client):
    product = await make_product(fixed_price=Decimal("120000"), stock=5)
    user, h = await make_user(balance=500000)
    admin, ah = await make_user(roles=("orders_manager",))
    cart = await add(client, h, product.id, 2)
    assert cart["total"] == "240000"
    r = await client.post("/api/v1/orders", json={"expected_total": "240000"}, headers={**h, **idem()})
    assert r.status_code == 200, r.text
    number = r.json()["data"]["number"]
    assert r.json()["data"]["status"] == "pending_payment"
    r = await client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=h)
    assert r.status_code == 200, r.text
    assert await wallet_balance(user.id) == Decimal("260000")
    await run_jobs()
    r = await client.get(f"/api/v1/admin/orders/{number}", headers=ah)
    d = r.json()["data"]
    assert d["status"] == "processing"
    item_id = d["items"][0]["id"]
    r = await client.post(f"/api/v1/admin/orders/{number}/deliver", json={"item_id": item_id, "delivery": "LICENSE-ABC"}, headers=ah)
    assert r.status_code == 200, r.text
    r = await client.get(f"/api/v1/orders/{number}", headers=h)
    d = r.json()["data"]
    assert d["status"] == "completed"
    assert d["items"][0]["delivery"] == "LICENSE-ABC"
    async with SessionLocal() as db:
        stock = (await db.execute(select(Product.stock).where(Product.id == product.id))).scalar_one()
    assert stock == 3
    assert await trial_balance() == 0
    # loyalty points awarded on completion (240000/10000 = 24 points)
    r = await client.get("/api/v1/loyalty", headers=h)
    assert r.json()["data"]["points"] == 24


async def test_checkout_idempotent_and_concurrent_duplicate(client):
    product = await make_product()
    user, h = await make_user()
    await add(client, h, product.id)
    key = {"Idempotency-Key": uuid.uuid4().hex}
    results = await asyncio.gather(*[client.post("/api/v1/orders", json={}, headers={**h, **key}) for _ in range(5)])
    numbers = {r.json()["data"]["number"] for r in results if r.status_code == 200}
    assert len(numbers) == 1, [r.text for r in results]
    async with SessionLocal() as db:
        count = (await db.execute(text("SELECT count(*) FROM orders WHERE user_id=:u"), {"u": user.id})).scalar_one()
    assert count == 1


async def test_insufficient_stock_concurrent(client):
    product = await make_product(stock=1)
    users = [await make_user() for _ in range(4)]
    for _, h in users:
        await add(client, h, product.id)
    results = await asyncio.gather(*[client.post("/api/v1/orders", json={}, headers={**h, **idem()}) for _, h in users])
    ok = [r for r in results if r.status_code == 200]
    rejected = [r for r in results if r.status_code == 409]
    assert len(ok) == 1 and len(rejected) == 3
    assert all(r.json()["error"]["code"] == "out_of_stock" for r in rejected)
    async with SessionLocal() as db:
        assert (await db.execute(select(Product.stock).where(Product.id == product.id))).scalar_one() == 0


async def test_concurrent_wallet_spend_never_overdraws(client):
    product = await make_product(fixed_price=Decimal("50000"))
    user, h = await make_user(balance=100000)
    numbers = []
    for _ in range(5):
        await add(client, h, product.id)
        r = await client.post("/api/v1/orders", json={}, headers={**h, **idem()})
        numbers.append(r.json()["data"]["number"])
    results = await asyncio.gather(*[client.post(f"/api/v1/orders/{n}/pay", json={"method": "wallet"}, headers=h) for n in numbers])
    paid = [r for r in results if r.status_code == 200]
    assert len(paid) == 2, [r.status_code for r in results]
    assert all(r.json()["error"]["code"] == "insufficient_balance" for r in results if r.status_code != 200)
    assert await wallet_balance(user.id) == 0
    assert await trial_balance() == 0


async def test_double_pay_same_order_is_single_charge(client):
    product = await make_product(fixed_price=Decimal("30000"))
    user, h = await make_user(balance=100000)
    await add(client, h, product.id)
    number = (await client.post("/api/v1/orders", json={}, headers={**h, **idem()})).json()["data"]["number"]
    results = await asyncio.gather(*[client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=h) for _ in range(6)])
    assert all(r.status_code in (200, 409) for r in results)
    assert await wallet_balance(user.id) == Decimal("70000")


async def test_price_change_detected(client):
    product = await make_product(fixed_price=Decimal("100000"), stock=3)
    user, h = await make_user()
    cart = await add(client, h, product.id)
    seen_total = cart["total"]
    async with SessionLocal() as db:
        await db.execute(text("UPDATE products SET fixed_price=110000 WHERE id=:i"), {"i": product.id})
        await db.commit()
    r = await client.post("/api/v1/orders", json={"expected_total": seen_total}, headers={**h, **idem()})
    assert r.status_code == 409 and r.json()["error"]["code"] == "price_changed"
    assert r.json()["error"]["details"]["current"] == "110000"
    async with SessionLocal() as db:  # rolled back: no order, stock untouched, cart intact
        assert (await db.execute(text("SELECT count(*) FROM orders WHERE user_id=:u"), {"u": user.id})).scalar_one() == 0
        assert (await db.execute(select(Product.stock).where(Product.id == product.id))).scalar_one() == 3
    r = await client.get("/api/v1/cart", headers=h)
    assert r.json()["data"]["total"] == "110000"


async def test_snapshot_survives_price_change(client):
    product = await make_product(fixed_price=Decimal("90000"))
    user, h = await make_user()
    await add(client, h, product.id)
    number = (await client.post("/api/v1/orders", json={}, headers={**h, **idem()})).json()["data"]["number"]
    async with SessionLocal() as db:
        await db.execute(text("UPDATE products SET fixed_price=150000 WHERE id=:i"), {"i": product.id})
        await db.commit()
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["total"] == "90000" and d["items"][0]["unit_price"] == "90000"


async def test_cancel_restores_stock(client):
    product = await make_product(stock=2)
    user, h = await make_user()
    await add(client, h, product.id, 2)
    number = (await client.post("/api/v1/orders", json={}, headers={**h, **idem()})).json()["data"]["number"]
    r = await client.post(f"/api/v1/orders/{number}/cancel", headers=h)
    assert r.json()["data"]["status"] == "cancelled"
    async with SessionLocal() as db:
        assert (await db.execute(select(Product.stock).where(Product.id == product.id))).scalar_one() == 2
    r = await client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=h)
    assert r.status_code == 409


async def test_refund_completed_order_to_wallet(client):
    product = await make_product(fixed_price=Decimal("40000"))
    user, h = await make_user(balance=40000)
    fin, fh = await make_user(roles=("finance_manager",))
    ops, oh = await make_user(roles=("orders_manager",))
    await add(client, h, product.id)
    number = (await client.post("/api/v1/orders", json={}, headers={**h, **idem()})).json()["data"]["number"]
    await client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=h)
    await run_jobs()
    d = (await client.get(f"/api/v1/admin/orders/{number}", headers=oh)).json()["data"]
    await client.post(f"/api/v1/admin/orders/{number}/deliver", json={"item_id": d["items"][0]["id"], "delivery": "X"}, headers=oh)
    assert await wallet_balance(user.id) == 0
    # orders manager lacks finance.manage
    r = await client.post(f"/api/v1/admin/orders/{number}/refund", json={"reason": "درخواست مشتری"}, headers=oh)
    assert r.status_code == 403
    results = await asyncio.gather(*[client.post(f"/api/v1/admin/orders/{number}/refund", json={"reason": "درخواست مشتری"}, headers=fh) for _ in range(3)])
    assert sum(r.status_code == 200 for r in results) >= 1
    assert await wallet_balance(user.id) == Decimal("40000")  # refunded exactly once
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "refunded"
    assert await trial_balance() == 0


async def test_ledger_is_append_only():
    import pytest
    from sqlalchemy.exc import DBAPIError
    await make_user(balance=1000)
    async with SessionLocal() as db:
        with pytest.raises(DBAPIError):
            await db.execute(text("UPDATE ledger_entries SET credit = credit + 1"))
        await db.rollback()
        with pytest.raises(DBAPIError):
            await db.execute(text("DELETE FROM wallet_transactions"))
        await db.rollback()
