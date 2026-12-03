"""Phase 3: brands, campaigns, public/personal coupons, refund requests, phone change, broadcasts, analytics,
inventory, navigation, files and the payments console."""
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select

from app.core.database import SessionLocal
from app.models import Notification, User
from tests.conftest import idem, make_product, make_user, run_jobs, wallet_balance

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


async def test_brands_admin_and_public(client):
    _, oh = await make_user(roles=("owner",))
    _, sh = await make_user(roles=("support",))
    assert (await client.post("/api/v1/admin/brands", json={"name": "استیم"}, headers=sh)).status_code == 403
    slug = f"steam-{uuid.uuid4().hex[:6]}"
    r = await client.post("/api/v1/admin/brands", json={"name": "استیم", "name_en": "Steam", "slug": slug,
                                                       "logo_url": "javascript:alert(1)"}, headers=oh)
    assert r.status_code == 422
    b = (await client.post("/api/v1/admin/brands", json={"name": "استیم", "name_en": "Steam", "slug": slug}, headers=oh)).json()["data"]
    assert (await client.post("/api/v1/admin/brands", json={"name": "دیگر", "slug": slug}, headers=oh)).status_code == 409
    p = await make_product(brand_id=b["id"], fixed_price=Decimal("50000"))
    brands = {x["slug"]: x for x in (await client.get("/api/v1/brands")).json()["data"]}
    assert brands[slug]["product_count"] == 1
    listed = (await client.get(f"/api/v1/products?brand={slug}")).json()["data"]
    assert [x["id"] for x in listed] == [p.id] and listed[0]["brand"] == {"slug": slug, "name": "استیم"}
    assert (await client.get(f"/api/v1/brands/{slug}")).json()["data"]["name_en"] == "Steam"
    # soft delete hides the brand everywhere public; the product survives
    assert (await client.delete(f"/api/v1/admin/brands/{b['id']}", headers=oh)).status_code == 200
    assert (await client.get(f"/api/v1/brands/{slug}")).status_code == 404
    assert (await client.get(f"/api/v1/products/{p.slug}")).json()["data"]["brand"] is None
    assert (await client.post(f"/api/v1/admin/brands/{b['id']}/restore", headers=oh)).status_code == 200


async def test_campaigns_and_public_coupons(client):
    _, oh = await make_user(roles=("owner",))
    user, ch = await make_user()
    p1 = await make_product(fixed_price=Decimal("10000"))
    p2 = await make_product(fixed_price=Decimal("20000"))
    code = f"PUB{uuid.uuid4().hex[:6].upper()}"
    personal = f"VIP{uuid.uuid4().hex[:6].upper()}"
    assert (await client.post("/api/v1/admin/coupons", json={"code": code, "type": "percent", "value": "10", "is_public": True,
                                                             "description": "تخفیف عمومی"}, headers=oh)).status_code == 200
    assert (await client.post("/api/v1/admin/coupons", json={"code": personal, "type": "fixed", "value": "5000", "is_public": True,
                                                             "user_ids": [user.id]}, headers=oh)).status_code == 200
    public = [c["code"] for c in (await client.get("/api/v1/coupons/public")).json()["data"]]
    assert code in public and personal not in public  # targeted codes never leak to the public list
    mine = (await client.get("/api/v1/coupons/mine", headers=ch)).json()["data"]
    codes = {c["code"]: c for c in mine["available"]}
    assert personal in codes and codes[personal]["personal"] and code in codes
    assert mine["history"] == [] and mine["total_saved"] == "0"

    slug = f"yalda-{uuid.uuid4().hex[:6]}"
    base = {"title": "جشنوارهٔ یلدا", "slug": slug, "accent": "rose"}
    assert (await client.post("/api/v1/admin/campaigns", json=base, headers=oh)).status_code == 422  # no products
    assert (await client.post("/api/v1/admin/campaigns", json={**base, "product_ids": [p1.id], "coupon_code": "NOPE-X"}, headers=oh)).status_code == 422
    r = await client.post("/api/v1/admin/campaigns", json={**base, "product_ids": [p1.id], "coupon_code": personal}, headers=oh)
    assert r.status_code == 422 and r.json()["error"]["code"] == "coupon_targeted"  # personal codes stay private
    now = datetime.now(timezone.utc)
    c = (await client.post("/api/v1/admin/campaigns", json={**base, "product_ids": [p2.id, p1.id], "coupon_code": code.lower(),
                                                          "ends_at": (now + timedelta(days=3)).isoformat()}, headers=oh)).json()["data"]
    assert c["state"] == "live" and c["coupon_code"] == code
    d = (await client.get(f"/api/v1/campaigns/{slug}")).json()["data"]
    assert [x["id"] for x in d["products"]] == [p2.id, p1.id] and d["coupon"]["code"] == code
    assert slug in [x["slug"] for x in (await client.get("/api/v1/campaigns?home=true")).json()["data"]]
    # upcoming: listed but not on the home strip
    up = {**base, "slug": slug + "-up", "product_ids": [p1.id], "starts_at": (now + timedelta(days=1)).isoformat()}
    assert (await client.post("/api/v1/admin/campaigns", json=up, headers=oh)).json()["data"]["state"] == "upcoming"
    assert slug + "-up" not in [x["slug"] for x in (await client.get("/api/v1/campaigns?home=true")).json()["data"]]
    assert slug + "-up" in [x["slug"] for x in (await client.get("/api/v1/campaigns")).json()["data"]]
    # ended: page stays reachable (SEO) but the campaign is no longer listed
    body = {**base, "product_ids": [p1.id], "starts_at": (now - timedelta(days=5)).isoformat(), "ends_at": (now - timedelta(days=1)).isoformat()}
    assert (await client.put(f"/api/v1/admin/campaigns/{c['id']}", json=body, headers=oh)).json()["data"]["state"] == "ended"
    assert slug not in [x["slug"] for x in (await client.get("/api/v1/campaigns")).json()["data"]]
    assert (await client.get(f"/api/v1/campaigns/{slug}")).json()["data"]["state"] == "ended"
    await client.delete(f"/api/v1/admin/campaigns/{c['id']}", headers=oh)
    assert (await client.get(f"/api/v1/campaigns/{slug}")).status_code == 404


async def test_refund_request_flow(client):
    _, oh = await make_user(roles=("owner",))
    _, sh = await make_user(roles=("support",))
    user, ch = await make_user(balance=100000)
    _, other = await make_user()
    product = await make_product(fixed_price=Decimal("30000"), stock=10)

    await client.post("/api/v1/cart/items", json={"product_id": product.id, "quantity": 1}, headers=ch)
    unpaid = (await client.post("/api/v1/orders", json={}, headers={**ch, **idem()})).json()["data"]["number"]
    bad = await client.post("/api/v1/refund-requests", json={"order_number": unpaid, "reason": "not_delivered",
                                                             "description": "سفارش پرداخت نشده است"}, headers=ch)
    assert bad.status_code == 409 and bad.json()["error"]["code"] == "refund_not_allowed"
    assert (await client.post(f"/api/v1/orders/{unpaid}/pay", json={"method": "wallet"}, headers=ch)).status_code == 200
    assert await wallet_balance(user.id) == Decimal("70000")

    elig = (await client.get(f"/api/v1/orders/{unpaid}/refund-eligibility", headers=ch)).json()["data"]
    assert elig["allowed"] is True and "not_delivered" in elig["reasons"]
    assert (await client.get(f"/api/v1/orders/{unpaid}/refund-eligibility", headers=other)).status_code == 404
    payload = {"order_number": unpaid, "reason": "not_delivered", "description": "بعد از دو ساعت هنوز کد را دریافت نکرده‌ام."}
    assert (await client.post("/api/v1/refund-requests", json=payload, headers=other)).status_code == 404
    req = (await client.post("/api/v1/refund-requests", json=payload, headers=ch)).json()["data"]
    assert req["status"] == "pending" and req["order_number"] == unpaid
    assert (await client.post("/api/v1/refund-requests", json=payload, headers=ch)).status_code == 409  # one open request per order

    badges = (await client.get("/api/v1/admin/badges", headers=sh)).json()["data"]
    assert badges["refunds_pending"] >= 1
    listed = (await client.get(f"/api/v1/admin/refund-requests?q={req['number']}", headers=sh)).json()["data"]
    assert listed[0]["number"] == req["number"] and listed[0]["phone"] == user.phone
    # support can see, but only finance.manage can decide
    assert (await client.post(f"/api/v1/admin/refund-requests/{req['number']}/approve", json={}, headers=sh)).status_code == 403
    assert (await client.post(f"/api/v1/admin/refund-requests/{req['number']}/reject", json={}, headers=oh)).status_code == 422
    ok_ = await client.post(f"/api/v1/admin/refund-requests/{req['number']}/approve", json={"note": "تأیید شد"}, headers=oh)
    assert ok_.status_code == 200 and ok_.json()["data"]["status"] == "approved"
    assert await wallet_balance(user.id) == Decimal("100000")
    assert (await client.get(f"/api/v1/orders/{unpaid}", headers=ch)).json()["data"]["status"] == "refunded"
    assert (await client.post(f"/api/v1/admin/refund-requests/{req['number']}/approve", json={}, headers=oh)).status_code == 409
    mine = (await client.get("/api/v1/refund-requests", headers=ch)).json()
    assert mine["data"][0]["status"] == "approved" and mine["meta"]["window_days"] == 7


async def test_phone_change_with_otp(client, monkeypatch):
    from app.services import auth as auth_service
    monkeypatch.setattr(auth_service, "random_digits", lambda n=6: "246810")
    user, ch = await make_user()
    taken, _ = await make_user()
    r = await client.post("/api/v1/users/me/phone/request", json={"phone": taken.phone}, headers=ch)
    assert r.status_code == 409 and r.json()["error"]["code"] == "phone_taken"
    assert (await client.post("/api/v1/users/me/phone/request", json={"phone": user.phone}, headers=ch)).status_code == 422
    new = "0935" + str(uuid.uuid4().int)[:7]
    assert (await client.post("/api/v1/users/me/phone/request", json={"phone": new}, headers=ch)).status_code == 200
    assert (await client.post("/api/v1/users/me/phone/verify", json={"phone": new, "code": "111111"}, headers=ch)).status_code == 401
    r = await client.post("/api/v1/users/me/phone/verify", json={"phone": new, "code": "246810"}, headers=ch)
    assert r.status_code == 200 and r.json()["data"]["phone"] == new
    async with SessionLocal() as db:
        assert (await db.get(User, user.id)).phone == new
        n = (await db.execute(select(Notification).where(Notification.user_id == user.id, Notification.event == "security"))).scalars().first()
        assert n is not None and new[-4:] in n.body


async def test_broadcast_queue_and_permissions(client):
    _, oh = await make_user(roles=("owner",))
    _, sh = await make_user(roles=("support",))
    target, th = await make_user()
    body = {"title": "اطلاعیهٔ جشنواره", "body": "جشنوارهٔ یلدا شروع شد!", "link": "/campaigns", "audience": "users",
            "phones": [target.phone], "channels": ["inapp"]}
    assert (await client.post("/api/v1/admin/broadcasts", json=body, headers=sh)).status_code == 403
    assert (await client.post("/api/v1/admin/broadcasts", json={**body, "link": "//evil.example"}, headers=oh)).status_code == 422
    assert (await client.post("/api/v1/admin/broadcasts", json={**body, "channels": ["sms"]}, headers=oh)).status_code == 422
    assert (await client.post("/api/v1/admin/broadcasts/preview", json=body, headers=oh)).json()["data"]["recipients"] == 1
    b = (await client.post("/api/v1/admin/broadcasts", json=body, headers=oh)).json()["data"]
    assert b["status"] == "queued" and b["total"] == 1
    await run_jobs()
    done = next(x for x in (await client.get("/api/v1/admin/broadcasts", headers=oh)).json()["data"] if x["id"] == b["id"])
    assert done["status"] == "done" and done["sent"] == 1
    notes = (await client.get("/api/v1/notifications", headers=th)).json()["data"]
    assert any(n["title"] == "اطلاعیهٔ جشنواره" and n["link"] == "/campaigns" for n in notes)


async def test_tracking_behavior_inventory_navigation_files_payments(client):
    _, oh = await make_user(roles=("owner",))
    _, sh = await make_user(roles=("support",))
    _, ch = await make_user()
    out = await make_product(fixed_price=Decimal("10000"), stock=0)
    low = await make_product(fixed_price=Decimal("10000"), stock=2)

    assert (await client.post("/api/v1/track", json={"type": "product_view", "id": low.id})).json()["data"]["tracked"] is True
    assert (await client.post("/api/v1/track", json={"type": "product_view", "id": 999999999})).json()["data"]["tracked"] is False
    q = f"zz{uuid.uuid4().hex[:6]}"
    assert (await client.post("/api/v1/track", json={"type": "search", "q": q, "results": 0})).json()["data"]["tracked"] is True
    await client.post("/api/v1/cart/items", json={"product_id": low.id, "quantity": 1}, headers=ch)
    beh = (await client.get("/api/v1/admin/analytics/behavior?days=7", headers=sh)).json()["data"]
    assert beh["funnel"]["product_views"] >= 1 and beh["funnel"]["cart_adds"] >= 1 and len(beh["daily"]) == 7
    assert q in [x["q"] for x in beh["zero_result_searches"]]
    assert any(x["id"] == low.id for x in beh["top_viewed"])

    # inventory (products.manage)
    assert (await client.get("/api/v1/admin/inventory", headers=sh)).status_code == 403
    inv = (await client.get("/api/v1/admin/inventory?filter=out", headers=oh)).json()
    assert out.id in [x["id"] for x in inv["data"]] and inv["meta"]["out_count"] >= 1
    assert low.id in [x["id"] for x in (await client.get("/api/v1/admin/inventory?filter=low", headers=oh)).json()["data"]]
    assert (await client.put(f"/api/v1/admin/inventory/{out.id}", json={"stock": 40}, headers=oh)).json()["data"]["stock"] == 40
    assert (await client.put(f"/api/v1/admin/inventory/{out.id}", json={"stock": -1}, headers=oh)).status_code == 422

    # navigation (content.manage)
    nav = (await client.get("/api/v1/site/navigation")).json()["data"]
    assert len(nav["footer_columns"]) == 4 and nav["header_links"]
    bad = {**nav, "header_links": [{"label": "x", "href": "javascript:alert(1)"}]}
    assert (await client.put("/api/v1/admin/navigation", json={"value": bad}, headers=oh)).status_code == 422
    good = {**nav, "footer_tagline": "شعار تازه"}
    assert (await client.put("/api/v1/admin/navigation", json={"value": good}, headers=sh)).status_code == 403
    assert (await client.put("/api/v1/admin/navigation", json={"value": good}, headers=oh)).status_code == 200
    assert (await client.get("/api/v1/site/navigation")).json()["data"]["footer_tagline"] == "شعار تازه"

    # files: upload, in-use protection, recoverable delete
    up = (await client.post("/api/v1/admin/files", files={"file": ("a.png", PNG, "image/png")}, headers=oh)).json()["data"]
    name = up["name"]
    files = (await client.get("/api/v1/admin/files?folder=media", headers=oh)).json()["data"]
    assert any(f["name"] == name and f["in_use"] is False for f in files)
    b = (await client.post("/api/v1/admin/brands", json={"name": "برند فایل", "slug": f"fb-{uuid.uuid4().hex[:6]}", "logo_url": up["url"]}, headers=oh)).json()["data"]
    assert (await client.delete(f"/api/v1/admin/files/media/{name}", headers=oh)).status_code == 409
    await client.put(f"/api/v1/admin/brands/{b['id']}", json={"name": "برند فایل", "slug": b["slug"]}, headers=oh)
    assert (await client.delete(f"/api/v1/admin/files/media/{name}", headers=oh)).status_code == 200
    assert (await client.delete("/api/v1/admin/files/media/..%2F..%2Fetc", headers=oh)).status_code == 404

    # payments console (finance.view)
    assert (await client.get("/api/v1/admin/payments", headers=sh)).status_code == 403
    pays = (await client.get("/api/v1/admin/payments?status=succeeded", headers=oh)).json()
    assert "succeeded_amount" in pays["meta"]


async def test_recommendations(client):
    product = await make_product(fixed_price=Decimal("10000"))
    sibling = await make_product(fixed_price=Decimal("12000"), category_id=product.category_id)
    _, ch = await make_user()
    anon = (await client.get(f"/api/v1/recommendations?seen={product.id}")).json()["data"]
    assert anon["basis"] == "recent" and sibling.id in [p["id"] for p in anon["products"]]
    assert product.id not in [p["id"] for p in anon["products"]]
    me = (await client.get(f"/api/v1/recommendations?seen={product.id}", headers=ch)).json()["data"]
    assert me["basis"] == "recent" and isinstance(me["coupons"], list)
    ids = [p["id"] for p in me["products"]]
    assert sibling.id in ids and product.id not in ids and len(ids) == len(set(ids))  # related first, topped up, no dupes


async def test_phase3_admin_endpoints_reject_customers_and_anonymous(client):
    """Every phase-3 console endpoint is enforced server-side (not only hidden in the UI)."""
    _, ch = await make_user()
    _, sh = await make_user(roles=("support",))
    reads = ["/api/v1/admin/brands", "/api/v1/admin/campaigns", "/api/v1/admin/refund-requests", "/api/v1/admin/payments",
             "/api/v1/admin/inventory", "/api/v1/admin/navigation", "/api/v1/admin/broadcasts", "/api/v1/admin/analytics/behavior",
             "/api/v1/admin/files"]
    for url in reads:
        assert (await client.get(url)).status_code == 401, url
        assert (await client.get(url, headers=ch)).status_code in (401, 403), url
    writes = [("post", "/api/v1/admin/brands", {"name": "x"}), ("post", "/api/v1/admin/campaigns", {"title": "x"}),
              ("put", "/api/v1/admin/navigation", {"value": {}}), ("post", "/api/v1/admin/broadcasts", {"title": "x", "body": "y"}),
              ("post", "/api/v1/admin/refund-requests/R-1/approve", {"note": "x"}), ("put", "/api/v1/admin/inventory/1", {"stock": 1})]
    for method, url, body in writes:
        assert (await getattr(client, method)(url, json=body, headers=ch)).status_code in (401, 403), url
    # support staff lacks finance/notifications/settings permissions
    for method, url, body in writes[2:5]:
        assert (await getattr(client, method)(url, json=body, headers=sh)).status_code == 403, url
