"""Phase 2: blog (admin + public visibility), store maintenance enforcement, order tabs, help pages, public stats."""
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from tests.conftest import idem, make_product, make_user

BODY = "این یک متن آزمایشی برای انتشار مقاله است که باید بیشتر از پنجاه نویسه باشد تا قابل انتشار شود. " * 3


async def test_blog_admin_and_public_visibility(client):
    _, oh = await make_user(roles=("owner",))
    _, sh = await make_user(roles=("support",))
    _, ch = await make_user()
    product = await make_product(fixed_price=Decimal("10000"), stock=5)

    # permission: support / customers cannot manage the blog
    assert (await client.get("/api/v1/admin/blog/posts", headers=sh)).status_code == 403
    assert (await client.get("/api/v1/admin/blog/posts", headers=ch)).status_code == 403

    cats = (await client.get("/api/v1/admin/blog/categories", headers=oh)).json()["data"]
    guide = next(c for c in cats if c["slug"] == "buying-guide")
    a = await client.post("/api/v1/admin/blog/authors", json={"name": "تیم محتوا", "slug": f"team-{uuid.uuid4().hex[:6]}", "bio": "نویسندگان JB"}, headers=oh)
    assert a.status_code == 200, a.text
    author = a.json()["data"]

    tag = f"t{uuid.uuid4().hex[:6]}"
    # unsafe urls rejected
    bad = await client.post("/api/v1/admin/blog/posts", json={"title": "بد", "cover_url": "javascript:alert(1)"}, headers=oh)
    assert bad.status_code == 422
    # too-short body can't be published
    short = await client.post("/api/v1/admin/blog/posts", json={"title": "کوتاه", "body": "کم", "status": "published"}, headers=oh)
    assert short.status_code == 422

    draft = (await client.post("/api/v1/admin/blog/posts", json={
        "title": f"راهنمای خرید گیفت کارت {tag}", "body": BODY, "category_id": guide["id"], "author_id": author["id"],
        "tags": [tag, tag, "  گیفت  "], "product_ids": [product.id]}, headers=oh)).json()["data"]
    assert draft["state"] == "draft" and draft["tags"] == [tag, "گیفت"] and draft["slug"].startswith("راهنمای-خرید")
    assert draft["reading_minutes"] >= 1
    # reserved slugs (would shadow /blog/category, /blog/author routes) are rejected
    for reserved in ("category", "author", "feed"):
        assert (await client.post("/api/v1/admin/blog/posts", json={"title": "عنوان رزرو", "slug": reserved}, headers=oh)).status_code == 422
    # duplicate slug conflicts
    assert (await client.post("/api/v1/admin/blog/posts", json={"title": "x y z", "slug": draft["slug"]}, headers=oh)).status_code == 409

    async def public_slugs(**params):
        q = "&".join(f"{k}={v}" for k, v in params.items())
        return [p["slug"] for p in (await client.get(f"/api/v1/blog/posts?{q}")).json()["data"]]

    assert draft["slug"] not in await public_slugs(tag=tag)
    assert (await client.get(f"/api/v1/blog/posts/{draft['slug']}")).status_code == 404

    # scheduled (future) stays hidden
    future = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    payload = {**{k: draft[k] for k in ("title", "slug", "body", "category_id", "author_id", "tags", "product_ids")}, "status": "published", "published_at": future}
    r = await client.put(f"/api/v1/admin/blog/posts/{draft['id']}", json=payload, headers=oh)
    assert r.status_code == 200 and r.json()["data"]["state"] == "scheduled"
    assert draft["slug"] not in await public_slugs(tag=tag)

    payload["published_at"] = None
    payload["published_at"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    r = await client.put(f"/api/v1/admin/blog/posts/{draft['id']}", json=payload, headers=oh)
    assert r.json()["data"]["state"] == "published"
    assert await public_slugs(tag=tag) == [draft["slug"]]
    assert await public_slugs(category="buying-guide", tag=tag) == [draft["slug"]]
    assert await public_slugs(author=author["slug"]) == [draft["slug"]]
    assert draft["slug"] in await public_slugs(q=tag)

    d = (await client.get(f"/api/v1/blog/posts/{draft['slug']}")).json()["data"]
    assert d["body"] == BODY and d["author"]["bio"] == "نویسندگان JB" and [p["id"] for p in d["products"]] == [product.id]
    assert "status" not in d and "product_ids" not in d
    au = (await client.get(f"/api/v1/blog/authors/{author['slug']}")).json()["data"]
    assert au["post_count"] == 1
    cats_pub = (await client.get("/api/v1/blog/categories")).json()["data"]
    assert next(c for c in cats_pub if c["slug"] == "buying-guide")["post_count"] >= 1
    assert draft["slug"] in [x["slug"] for x in (await client.get("/api/v1/blog/sitemap")).json()["data"]]

    # soft delete hides it; restore returns as draft
    assert (await client.delete(f"/api/v1/admin/blog/posts/{draft['id']}", headers=oh)).status_code == 200
    assert (await client.get(f"/api/v1/blog/posts/{draft['slug']}")).status_code == 404
    deleted = (await client.get("/api/v1/admin/blog/posts?state=deleted", headers=oh)).json()["data"]
    assert draft["id"] in [p["id"] for p in deleted]
    await client.post(f"/api/v1/admin/blog/posts/{draft['id']}/restore", headers=oh)
    assert (await client.get(f"/api/v1/admin/blog/posts/{draft['id']}", headers=oh)).json()["data"]["state"] == "draft"

    # deactivated category hides its posts
    r = await client.put(f"/api/v1/admin/blog/posts/{draft['id']}", json=payload, headers=oh)
    assert r.json()["data"]["state"] == "published"
    await client.put(f"/api/v1/admin/blog/categories/{guide['id']}", json={"name": guide["name"], "slug": guide["slug"], "is_active": False, "sort_order": 1}, headers=oh)
    assert draft["slug"] not in await public_slugs(tag=tag)
    await client.put(f"/api/v1/admin/blog/categories/{guide['id']}", json={"name": guide["name"], "slug": guide["slug"], "is_active": True, "sort_order": 1}, headers=oh)
    assert draft["slug"] in await public_slugs(tag=tag)


async def test_maintenance_blocks_customers_not_staff(client):
    _, oh = await make_user(roles=("owner",))
    product = await make_product(fixed_price=Decimal("10000"), stock=20)
    _, ch = await make_user(balance=100000)
    staff, sth = await make_user(roles=("support",), balance=100000)

    # a customer's pending order created while open
    await client.post("/api/v1/cart/items", json={"product_id": product.id, "quantity": 1}, headers=ch)
    number = (await client.post("/api/v1/orders", json={}, headers={**ch, **idem()})).json()["data"]["number"]

    r = await client.put("/api/v1/admin/settings/site", json={"value": {"mode": "maintenance", "message": "به‌روزرسانی شبانه"}}, headers=oh)
    assert r.status_code == 200, r.text
    try:
        st = (await client.get("/api/v1/site/status")).json()["data"]
        assert st == {"mode": "maintenance", "message": "به‌روزرسانی شبانه", "until": None}
        # customer: checkout, wallet pay, gateway pay and top-up are refused server-side
        await client.post("/api/v1/cart/items", json={"product_id": product.id, "quantity": 1}, headers=ch)
        r = await client.post("/api/v1/orders", json={}, headers={**ch, **idem()})
        assert r.status_code == 503 and r.json()["error"]["code"] == "store_unavailable"
        assert r.json()["error"]["message"] == "به‌روزرسانی شبانه"
        assert (await client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=ch)).status_code == 503
        assert (await client.post(f"/api/v1/orders/{number}/pay", json={"method": "zarinpal"}, headers=ch)).status_code == 503
        assert (await client.post("/api/v1/wallet/topup", json={"amount": 50000}, headers=ch)).status_code == 503
        # staff still can buy (to test the store during maintenance)
        await client.post("/api/v1/cart/items", json={"product_id": product.id, "quantity": 1}, headers=sth)
        assert (await client.post("/api/v1/orders", json={}, headers={**sth, **idem()})).status_code == 200
        # invalid mode rejected; an expired window re-opens automatically
        assert (await client.put("/api/v1/admin/settings/site", json={"value": {"mode": "party"}}, headers=oh)).status_code == 422
        await client.put("/api/v1/admin/settings/site", json={"value": {"mode": "maintenance", "until": "2020-01-01T00:00"}}, headers=oh)
        assert (await client.get("/api/v1/site/status")).json()["data"]["mode"] == "open"
    finally:
        await client.put("/api/v1/admin/settings/site", json={"value": {"mode": "open"}}, headers=oh)
    assert (await client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=ch)).status_code == 200


async def test_order_tabs_pages_stats_and_feedback(client):
    product = await make_product(fixed_price=Decimal("10000"), stock=20)
    _, ch = await make_user(balance=100000)
    for _ in range(2):
        await client.post("/api/v1/cart/items", json={"product_id": product.id, "quantity": 1}, headers=ch)
        n = (await client.post("/api/v1/orders", json={}, headers={**ch, **idem()})).json()["data"]["number"]
    await client.post(f"/api/v1/orders/{n}/cancel", headers=ch)
    c = (await client.get("/api/v1/orders/counts", headers=ch)).json()["data"]
    assert c["all"] == 2 and c["pending"] == 1 and c["cancelled"] == 1 and c["completed"] == 0
    rows = (await client.get("/api/v1/orders?group=cancelled", headers=ch)).json()["data"]
    assert [o["number"] for o in rows] == [n]
    assert (await client.get("/api/v1/orders?group=bogus", headers=ch)).status_code == 422
    assert (await client.get("/api/v1/orders/counts")).status_code == 401

    pages = (await client.get("/api/v1/pages")).json()["data"]
    keys = [p["key"] for p in pages]
    for k in ("faq", "guide", "delivery", "returns", "warranty", "payment-methods", "cancellation", "terms-of-sale", "cookies", "disputes", "trust"):
        assert k in keys
    assert all(p["title"] and p["body"] for p in pages)
    t = (await client.get("/api/v1/pages/trust")).json()["data"]
    assert "trust" in t

    s = (await client.get("/api/v1/stats/public")).json()["data"]
    assert set(s) == {"products", "categories", "completed_orders", "customers", "reviews", "average_rating"} and s["products"] >= 1

    meta = (await client.get("/api/v1/tickets/meta")).json()["data"]
    assert {"complaint", "suggestion", "bug"} <= set(meta["categories"])
    r = await client.post("/api/v1/tickets", data={"subject": "پیشنهاد بهبود", "body": "لطفاً حالت تاریک اضافه شود", "category": "suggestion"}, headers=ch)
    assert r.status_code == 200 and r.json()["data"]["category"] == "suggestion"


async def test_trust_badges_only_from_issuers(client):
    _, oh = await make_user(roles=("owner",))
    store = (await client.get("/api/v1/admin/settings", headers=oh)).json()["data"]["store"]
    bad = {**store, "trust": {"enamad_link": "https://evil.example/x"}}
    assert (await client.put("/api/v1/admin/settings/store", json={"value": bad}, headers=oh)).status_code == 422
    good = {**store, "trust": {"enamad_link": "https://trustseal.enamad.ir/?id=1&Code=abc", "enamad_image": "https://trustseal.enamad.ir/logo.aspx?id=1&Code=abc"}}
    assert (await client.put("/api/v1/admin/settings/store", json={"value": good}, headers=oh)).status_code == 200
    t = (await client.get("/api/v1/pages/trust")).json()["data"]["trust"]
    assert t["enamad_link"].startswith("https://trustseal.enamad.ir/")
    await client.put("/api/v1/admin/settings/store", json={"value": store}, headers=oh)
