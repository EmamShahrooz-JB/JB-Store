import asyncio
from decimal import Decimal
from urllib.parse import parse_qs, urlparse

from sqlalchemy import select, text

from app.core.database import SessionLocal
from app.models import Payment
from tests.conftest import idem, make_product, make_user, run_jobs, trial_balance, wallet_balance


async def order_for(client, h, price="100000"):
    p = await make_product(fixed_price=Decimal(price))
    await client.post("/api/v1/cart/items", json={"product_id": p.id}, headers=h)
    return (await client.post("/api/v1/orders", json={}, headers={**h, **idem()})).json()["data"]["number"]


def authority_of(url: str) -> str:
    return url.rstrip("/").rsplit("/", 1)[-1]


async def test_gateway_disabled_without_credentials(client):
    user, h = await make_user()
    number = await order_for(client, h)
    r = await client.post(f"/api/v1/orders/{number}/pay", json={"method": "zarinpal"}, headers=h)
    assert r.status_code == 503 and r.json()["error"]["code"] == "gateway_disabled"


async def test_successful_payment_and_duplicate_callbacks(client, zarinpal):
    user, h = await make_user()
    number = await order_for(client, h, "250000")
    r = await client.post(f"/api/v1/orders/{number}/pay", json={"method": "zarinpal"}, headers=h)
    assert r.status_code == 200, r.text
    url = r.json()["data"]["redirect_url"]
    assert url.startswith("https://sandbox.zarinpal.com/pg/StartPay/")
    authority = authority_of(url)
    assert zarinpal.payments[authority]["amount"] == 2_500_000  # rial = toman*10, from the order
    # replayed / concurrent callbacks
    results = await asyncio.gather(*[client.get(f"/api/v1/payments/callback/zarinpal?Authority={authority}&Status=OK") for _ in range(5)])
    assert all(r.status_code == 303 for r in results)
    pid = parse_qs(urlparse(results[0].headers["location"]).query)["id"][0]
    p = (await client.get(f"/api/v1/payments/{pid}", headers=h)).json()["data"]
    assert p["status"] == "succeeded" and p["ref_id"] == "987654"
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "paid"
    async with SessionLocal() as db:
        n = (await db.execute(text("SELECT count(*) FROM ledger_entries le JOIN payments p ON p.id = le.payment_id WHERE p.authority=:a"),
                              {"a": authority})).scalar_one()
    assert n == 2  # exactly one balanced journal
    assert zarinpal.verify_calls == 1
    assert await trial_balance() == 0


async def test_browser_status_ok_is_not_trusted(client, zarinpal):
    user, h = await make_user()
    number = await order_for(client, h)
    url = (await client.post(f"/api/v1/orders/{number}/pay", json={"method": "zarinpal"}, headers=h)).json()["data"]["redirect_url"]
    authority = authority_of(url)
    zarinpal.payments[authority]["paid"] = False  # user did not actually pay
    await client.get(f"/api/v1/payments/callback/zarinpal?Authority={authority}&Status=OK")
    async with SessionLocal() as db:
        p = (await db.execute(select(Payment).where(Payment.authority == authority))).scalar_one()
    assert p.status == "failed"
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "pending_payment"


async def test_forged_authority_rejected(client, zarinpal):
    r = await client.get("/api/v1/payments/callback/zarinpal?Authority=A000FAKE&Status=OK")
    assert r.status_code == 303 and "not_found" in r.headers["location"]


async def test_gateway_down_keeps_pending_then_reconciles(client, zarinpal):
    from app.services import payments as payment_service
    user, h = await make_user()
    number = await order_for(client, h)
    url = (await client.post(f"/api/v1/orders/{number}/pay", json={"method": "zarinpal"}, headers=h)).json()["data"]["redirect_url"]
    authority = authority_of(url)
    zarinpal.down = True
    await client.get(f"/api/v1/payments/callback/zarinpal?Authority={authority}&Status=OK")
    async with SessionLocal() as db:
        p = (await db.execute(select(Payment).where(Payment.authority == authority))).scalar_one()
        assert p.status == "pending"
        await db.execute(text("UPDATE payments SET created_at = now() - interval '10 minutes' WHERE id=:i"), {"i": p.id})
        await db.commit()
    zarinpal.down = False
    async with SessionLocal() as db:
        await payment_service.reconcile_pending(db)
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "paid"


async def test_wallet_topup_via_gateway(client, zarinpal):
    user, h = await make_user()
    r = await client.post("/api/v1/wallet/topup", json={"amount": 75000}, headers=h)
    assert r.status_code == 200, r.text
    authority = authority_of(r.json()["data"]["redirect_url"])
    await client.get(f"/api/v1/payments/callback/zarinpal?Authority={authority}&Status=OK")
    await client.get(f"/api/v1/payments/callback/zarinpal?Authority={authority}&Status=OK")
    assert await wallet_balance(user.id) == Decimal("75000")
    r = await client.post("/api/v1/wallet/topup", json={"amount": 500}, headers=h)
    assert r.status_code == 422  # below min top-up


async def test_payment_after_cancellation_goes_to_wallet(client, zarinpal):
    user, h = await make_user()
    number = await order_for(client, h, "60000")
    url = (await client.post(f"/api/v1/orders/{number}/pay", json={"method": "zarinpal"}, headers=h)).json()["data"]["redirect_url"]
    await client.post(f"/api/v1/orders/{number}/cancel", headers=h)
    await client.get(f"/api/v1/payments/callback/zarinpal?Authority={authority_of(url)}&Status=OK")
    assert await wallet_balance(user.id) == Decimal("60000")
    d = (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]
    assert d["status"] == "cancelled"
    assert await trial_balance() == 0


async def test_cancelled_callback_marks_failed_and_hints_ui(client, zarinpal):
    user, h = await make_user()
    number = await order_for(client, h)
    url = (await client.post(f"/api/v1/orders/{number}/pay", json={"method": "zarinpal"}, headers=h)).json()["data"]["redirect_url"]
    authority = authority_of(url)
    zarinpal.payments[authority]["paid"] = False  # user hit "cancel" at the gateway
    r = await client.get(f"/api/v1/payments/callback/zarinpal?Authority={authority}&Status=NOK")
    assert r.status_code == 303
    q = parse_qs(urlparse(r.headers["location"]).query)
    assert q.get("gw") == ["cancelled"] and q.get("id")
    p = (await client.get(f"/api/v1/payments/{q['id'][0]}", headers=h)).json()["data"]
    assert p["status"] == "failed"
    # order stays payable
    assert (await client.get(f"/api/v1/orders/{number}", headers=h)).json()["data"]["status"] == "pending_payment"
