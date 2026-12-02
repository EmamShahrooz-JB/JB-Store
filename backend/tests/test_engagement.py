"""Reviews, Q&A, wishlist, back-in-stock alerts, advanced catalog filters and search suggestions."""
import uuid
from decimal import Decimal

from sqlalchemy import select, text

from app.core.database import SessionLocal
from app.models import Notification, StockAlert
from app.services import engagement
from tests.conftest import idem, make_product, make_user, run_jobs


async def test_review_moderation_rating_and_verified_badge(client):
    product = await make_product(fixed_price=Decimal("50000"), stock=10)
    buyer, bh = await make_user(balance=200000)
    stranger, sh = await make_user()
    mod, mh = await make_user(roles=("support",))

    # buyer purchases & receives the product -> verified review
    await client.post("/api/v1/cart/items", json={"product_id": product.id, "quantity": 1}, headers=bh)
    number = (await client.post("/api/v1/orders", json={}, headers={**bh, **idem()})).json()["data"]["number"]
    assert (await client.post(f"/api/v1/orders/{number}/pay", json={"method": "wallet"}, headers=bh)).status_code == 200
    await run_jobs()
    admin, ah = await make_user(roles=("orders_manager",))
    item_id = (await client.get(f"/api/v1/admin/orders/{number}", headers=ah)).json()["data"]["items"][0]["id"]
    await client.post(f"/api/v1/admin/orders/{number}/deliver", json={"item_id": item_id, "delivery": "CODE-1"}, headers=ah)

    r = await client.post(f"/api/v1/products/{product.slug}/reviews", json={"rating": 5, "title": "عالی", "body": "سریع تحویل شد"}, headers=bh)
    assert r.status_code == 200, r.text
    assert r.json()["data"]["verified"] is True and r.json()["data"]["status"] == "pending"
    r = await client.post(f"/api/v1/products/{product.slug}/reviews", json={"rating": 2}, headers=sh)
    assert r.json()["data"]["verified"] is False
    # out-of-range rating rejected; anonymous rejected
    assert (await client.post(f"/api/v1/products/{product.slug}/reviews", json={"rating": 6}, headers=sh)).status_code == 422
    assert (await client.post(f"/api/v1/products/{product.slug}/reviews", json={"rating": 4})).status_code == 401

    # nothing public until approved
    r = await client.get(f"/api/v1/products/{product.slug}/reviews")
    assert r.json()["data"]["items"] == [] and r.json()["data"]["summary"]["count"] == 0

    # customers can't moderate
    assert (await client.get("/api/v1/admin/reviews", headers=bh)).status_code == 403
    rows = (await client.get(f"/api/v1/admin/reviews?status=pending&q={product.title}", headers=mh)).json()["data"]
    mine = [x for x in rows if x["product"]["id"] == product.id]
    assert len(mine) == 2
    for x in mine:
        r = await client.patch(f"/api/v1/admin/reviews/{x['id']}", json={"status": "approved", "reply": "ممنون از شما"}, headers=mh)
        assert r.status_code == 200, r.text

    r = await client.get(f"/api/v1/products/{product.slug}/reviews")
    d = r.json()["data"]
    assert d["summary"] == {"average": "3.5", "count": 2, "distribution": {"1": 0, "2": 1, "3": 0, "4": 0, "5": 1}}
    assert {i["reply"] for i in d["items"]} == {"ممنون از شما"}
    assert "phone" not in d["items"][0] and "user_id" not in d["items"][0]
    r = await client.get(f"/api/v1/products/{product.slug}/reviews?verified=true")
    assert [i["rating"] for i in r.json()["data"]["items"]] == [5]

    # rating flows into cards & detail
    detail = (await client.get(f"/api/v1/products/{product.slug}")).json()["data"]
    assert detail["rating"] == "3.5" and detail["review_count"] == 2
    cards = (await client.get(f"/api/v1/products?ids={product.id}")).json()["data"]
    assert cards[0]["rating"] == "3.5"

    # editing re-queues moderation (drops from public list)
    await client.post(f"/api/v1/products/{product.slug}/reviews", json={"rating": 1}, headers=sh)
    assert (await client.get(f"/api/v1/products/{product.slug}/reviews")).json()["data"]["summary"]["count"] == 1

    # buyer got an in-app notification for approval
    async with SessionLocal() as db:
        events = (await db.execute(select(Notification.event).where(Notification.user_id == buyer.id))).scalars().all()
    assert "review_approved" in events and "review_replied" in events

    me = (await client.get(f"/api/v1/products/{product.slug}/me", headers=bh)).json()["data"]
    assert me["purchased"] is True and me["review"]["rating"] == 5


async def test_questions_flow(client):
    product = await make_product()
    user, h = await make_user()
    mod, mh = await make_user(roles=("product_operator",))
    assert (await client.post(f"/api/v1/products/{product.slug}/questions", json={"question": "کوتاه"[:3]}, headers=h)).status_code == 422
    r = await client.post(f"/api/v1/products/{product.slug}/questions", json={"question": "آیا برای ریجن ترکیه هم کار می‌کند؟"}, headers=h)
    assert r.status_code == 200 and r.json()["data"]["status"] == "pending"
    qid = r.json()["data"]["id"]
    assert (await client.get(f"/api/v1/products/{product.slug}/questions")).json()["data"] == []
    me = (await client.get(f"/api/v1/products/{product.slug}/me", headers=h)).json()["data"]
    assert len(me["pending_questions"]) == 1
    r = await client.patch(f"/api/v1/admin/questions/{qid}", json={"answer": "بله، همهٔ ریجن‌ها پشتیبانی می‌شوند."}, headers=mh)
    assert r.status_code == 200 and r.json()["data"]["status"] == "published"
    items = (await client.get(f"/api/v1/products/{product.slug}/questions")).json()["data"]
    assert items[0]["answer"].startswith("بله")
    async with SessionLocal() as db:
        n = (await db.execute(select(Notification).where(Notification.user_id == user.id, Notification.event == "question_answered"))).scalars().all()
    assert len(n) == 1


async def test_wishlist_and_stock_alert(client):
    product = await make_product(stock=0)
    user, h = await make_user()
    other, oh = await make_user()
    assert (await client.get("/api/v1/wishlist")).status_code == 401
    for _ in range(2):  # idempotent
        assert (await client.post("/api/v1/wishlist", json={"product_id": product.id}, headers=h)).status_code == 200
    assert (await client.get("/api/v1/wishlist/ids", headers=h)).json()["data"] == [product.id]
    assert (await client.get("/api/v1/wishlist/ids", headers=oh)).json()["data"] == []
    w = (await client.get("/api/v1/wishlist", headers=h)).json()["data"]
    assert w[0]["id"] == product.id and w[0]["available"] is False and w[0]["listed"] is True
    assert (await client.post("/api/v1/wishlist", json={"product_id": 99999999}, headers=h)).status_code == 404
    await client.delete(f"/api/v1/wishlist/{product.id}", headers=h)
    assert (await client.get("/api/v1/wishlist/ids", headers=h)).json()["data"] == []

    assert (await client.post("/api/v1/stock-alerts", json={"product_id": product.id}, headers=h)).status_code == 200
    async with SessionLocal() as db:
        assert await engagement.dispatch_stock_alerts(db) == 0  # still out of stock
        await db.execute(text("UPDATE products SET stock=7 WHERE id=:i"), {"i": product.id})
        await db.commit()
    async with SessionLocal() as db:
        sent = await engagement.dispatch_stock_alerts(db)
        await db.commit()
    assert sent >= 1
    async with SessionLocal() as db:
        a = (await db.execute(select(StockAlert).where(StockAlert.user_id == user.id))).scalar_one()
        assert a.notified_at is not None
        n = (await db.execute(select(Notification).where(Notification.user_id == user.id, Notification.event == "back_in_stock"))).scalars().all()
        assert len(n) == 1
    async with SessionLocal() as db:  # not sent twice
        await engagement.dispatch_stock_alerts(db)
        await db.commit()
        n = (await db.execute(select(Notification).where(Notification.user_id == user.id, Notification.event == "back_in_stock"))).scalars().all()
        assert len(n) == 1
    alerts = (await client.get("/api/v1/stock-alerts", headers=h)).json()["data"]
    assert alerts[0]["notified_at"] is not None
    await client.delete(f"/api/v1/stock-alerts/{product.id}", headers=h)
    assert (await client.get("/api/v1/stock-alerts", headers=h)).json()["data"] == []


async def test_catalog_filters_ids_and_suggest(client):
    tag = uuid.uuid4().hex[:6]
    cheap = await make_product(title=f"اشتراک {tag} ارزان", fixed_price=Decimal("30000"))
    pricey = await make_product(title=f"اشتراک {tag} گران", fixed_price=Decimal("900000"), compare_at_price=Decimal("1000000"))
    gone = await make_product(title=f"اشتراک {tag} ناموجود", fixed_price=Decimal("50000"), stock=0)
    base = f"/api/v1/products?q={tag}"
    titles = lambda r: [c["title"] for c in r.json()["data"]]  # noqa: E731
    assert len(titles(await client.get(base))) == 3
    assert titles(await client.get(base + "&sort=price_asc")) == [cheap.title, gone.title, pricey.title]
    assert set(titles(await client.get(base + "&in_stock=true"))) == {cheap.title, pricey.title}
    assert titles(await client.get(base + "&on_sale=true")) == [pricey.title]
    assert set(titles(await client.get(base + "&min_price=40000&max_price=100000"))) == {gone.title}
    r = await client.get(base + "&min_price=40000")
    assert r.json()["meta"]["total"] == 2
    # Arabic letter variants normalised
    assert len(titles(await client.get(f"/api/v1/products?q={tag}".replace("ی", "ي")))) == 3
    # ids keeps requested order
    r = await client.get(f"/api/v1/products?ids={pricey.id},{cheap.id},abc")
    assert r.json()["data"] == []
    r = await client.get(f"/api/v1/products?ids={pricey.id},{cheap.id}")
    assert [c["id"] for c in r.json()["data"]] == [pricey.id, cheap.id]
    # suggest
    s = (await client.get(f"/api/v1/search/suggest?q={tag}")).json()["data"]
    assert len(s["products"]) == 3 and set(s["products"][0]) == {"id", "slug", "title", "image_url", "price", "available", "category"}
    assert (await client.get("/api/v1/search/suggest?q=a")).json()["data"]["products"] == []
    # similar products exposed on detail
    d = (await client.get(f"/api/v1/products/{cheap.slug}")).json()["data"]
    assert {c["id"] for c in d["similar"]} >= {pricey.id, gone.id}
