import asyncio
import uuid
from decimal import Decimal

from tests.conftest import idem, make_product, make_user, run_jobs, trial_balance, wallet_balance


async def test_coupon_percent_with_cap_and_category(client):
    admin, ah = await make_user(roles=("admin",))
    p = await make_product(fixed_price=Decimal("200000"))
    code = "OFF" + uuid.uuid4().hex[:6].upper()
    r = await client.post("/api/v1/admin/coupons", json={"code": code, "type": "percent", "value": "20", "max_discount": "30000",
                                                        "min_order_amount": "100000", "category_ids": [p.category_id]}, headers=ah)
    assert r.status_code == 200, r.text
    user, h = await make_user(balance=500000)
    await client.post("/api/v1/cart/items", json={"product_id": p.id}, headers=h)
    r = await client.post("/api/v1/cart/coupon", json={"code": code.lower()}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["data"]["discount"] == "30000" and r.json()["data"]["total"] == "170000"
    order = (await client.post("/api/v1/orders", json={}, headers={**h, **idem()})).json()["data"]
    assert order["total"] == "170000" and order["coupon_code"] == code
    # per-user limit 1
    await client.post("/api/v1/cart/items", json={"product_id": p.id}, headers=h)
    r = await client.post("/api/v1/cart/coupon", json={"code": code}, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "coupon_invalid"


async def test_coupon_usage_limit_under_concurrency(client):
    admin, ah = await make_user(roles=("admin",))
    p = await make_product(fixed_price=Decimal("100000"))
    code = "ONE" + uuid.uuid4().hex[:6].upper()
    await client.post("/api/v1/admin/coupons", json={"code": code, "type": "fixed", "value": "10000", "usage_limit": 1}, headers=ah)
    users = [await make_user() for _ in range(4)]
    for _, h in users:
        await client.post("/api/v1/cart/items", json={"product_id": p.id}, headers=h)
        assert (await client.post("/api/v1/cart/coupon", json={"code": code}, headers=h)).status_code == 200
    results = await asyncio.gather(*[client.post("/api/v1/orders", json={}, headers={**h, **idem()}) for _, h in users])
    assert sum(r.status_code == 200 for r in results) == 1


async def test_cancel_releases_coupon(client):
    admin, ah = await make_user(roles=("admin",))
    p = await make_product(fixed_price=Decimal("100000"))
    code = "REL" + uuid.uuid4().hex[:6].upper()
    await client.post("/api/v1/admin/coupons", json={"code": code, "type": "fixed", "value": "10000", "usage_limit": 1}, headers=ah)
    user, h = await make_user()
    await client.post("/api/v1/cart/items", json={"product_id": p.id}, headers=h)
    await client.post("/api/v1/cart/coupon", json={"code": code}, headers=h)
    number = (await client.post("/api/v1/orders", json={}, headers={**h, **idem()})).json()["data"]["number"]
    await client.post(f"/api/v1/orders/{number}/cancel", headers=h)
    other, oh = await make_user()
    await client.post("/api/v1/cart/items", json={"product_id": p.id}, headers=oh)
    assert (await client.post("/api/v1/cart/coupon", json={"code": code}, headers=oh)).status_code == 200


async def test_giftcard_single_use_and_concurrency(client):
    admin, ah = await make_user(roles=("admin",))
    r = await client.post("/api/v1/admin/giftcards", json={"amount": 50000}, headers=ah)
    assert r.status_code == 200, r.text
    code = r.json()["data"]["cards"][0]["code"]
    users = [await make_user() for _ in range(3)]
    results = await asyncio.gather(*[client.post("/api/v1/wallet/redeem-giftcard", json={"code": code}, headers=h) for _, h in users])
    assert sum(r.status_code == 200 for r in results) == 1
    total = sum([await wallet_balance(u.id) for u, _ in users], Decimal(0))
    assert total == Decimal("50000")
    listing = (await client.get("/api/v1/admin/giftcards", headers=ah)).json()["data"]
    assert all(code not in str(g) for g in listing)  # plaintext never stored/returned again
    assert await trial_balance() == 0


async def test_loyalty_redeem_and_reversal(client):
    from app.core.database import SessionLocal
    from app.services import loyalty
    p = await make_product(fixed_price=Decimal("100000"))
    user, h = await make_user(balance=200000)
    async with SessionLocal() as db:
        await loyalty.admin_grant(db, user.id, 200, "campaign", f"t:{uuid.uuid4()}")
        await db.commit()
    await client.post("/api/v1/cart/items", json={"product_id": p.id}, headers=h)
    cart = (await client.get("/api/v1/cart", headers=h)).json()["data"]
    assert cart["loyalty"]["usable_points"] == 200  # 200 pts * 100 = 20000 <= 30% of 100000
    order = (await client.post("/api/v1/orders", json={"use_points": 500}, headers={**h, **idem()})).json()["data"]
    assert order["loyalty_points_used"] == 200 and order["total"] == "80000"
    assert (await client.get("/api/v1/loyalty", headers=h)).json()["data"]["points"] == 0
    await client.post(f"/api/v1/orders/{order['number']}/cancel", headers=h)
    assert (await client.get("/api/v1/loyalty", headers=h)).json()["data"]["points"] == 200


async def test_affiliate_commission_once_and_no_self_referral(client):
    from app.core.database import SessionLocal
    from app.services import auth as auth_service
    ops, oh = await make_user(roles=("orders_manager",))
    ref_user, rh = await make_user()
    code = (await client.post("/api/v1/affiliate/join", headers=rh)).json()["data"]["code"]
    assert (await client.post("/api/v1/affiliate/click", json={"code": code})).json()["data"]["valid"] is True
    # a new customer signs up with the referral code
    async with SessionLocal() as db:
        cust, _ = await auth_service.get_or_create_user_by_phone(db, "0935" + uuid.uuid4().hex[:7].translate(str.maketrans("abcdef", "123456")), code)
        token = await auth_service.create_session(db, cust)
        await db.commit()
        cust_id = cust.id
    ch = {"Authorization": f"Bearer {token}"}
    from app.services import ledger, wallet
    async with SessionLocal() as db:
        await wallet.credit(db, cust_id, 100000, tx_type="adjustment", description="t", idem_key=f"f:{uuid.uuid4()}", counter_account=ledger.ADJUSTMENTS)
        await db.commit()
    p = await make_product(fixed_price=Decimal("100000"))
    await client.post("/api/v1/cart/items", json={"product_id": p.id}, headers=ch)
    number = (await client.post("/api/v1/orders", json={}, headers={**ch, **idem()})).json()["data"]["number"]
    assert (await client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=ch)).status_code == 200
    # no commission before completion
    assert (await client.get("/api/v1/affiliate", headers=rh)).json()["data"]["stats"]["orders"] == 0
    await run_jobs()
    d = (await client.get(f"/api/v1/admin/orders/{number}", headers=oh)).json()["data"]
    await client.post(f"/api/v1/admin/orders/{number}/deliver", json={"item_id": d["items"][0]["id"], "delivery": "ok"}, headers=oh)
    info = (await client.get("/api/v1/affiliate", headers=rh)).json()["data"]
    assert info["stats"]["orders"] == 1 and info["stats"]["approved"] == "5000"
    r = await client.post("/api/v1/affiliate/payouts", json={"amount": 5000, "iban": "IR" + "0" * 24}, headers=rh)
    assert r.status_code == 422  # below minimum payout
    assert await trial_balance() == 0
