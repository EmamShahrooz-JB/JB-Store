"""Reviews & ratings, product Q&A, wishlist and back-in-stock alerts."""
from __future__ import annotations

import logging
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import and_, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFound
from app.models import Order, OrderItem, Product, ProductQuestion, ProductReview, StockAlert, WishlistItem
from app.schemas.serializers import stock_state
from app.services.common import utcnow
from app.services.notifications import notify

logger = logging.getLogger("engagement")


# ------------------------------------------------------------------ ratings
def _avg(v) -> str | None:
    return str(Decimal(v).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)) if v is not None else None


async def rating_map(db: AsyncSession, product_ids: list[int]) -> dict[int, tuple[str | None, int]]:
    """{product_id: (average '4.3', approved_count)} for approved reviews only — one query for a whole page."""
    if not product_ids:
        return {}
    rows = (await db.execute(select(ProductReview.product_id, func.avg(ProductReview.rating), func.count())
                             .where(ProductReview.product_id.in_(product_ids), ProductReview.status == "approved")
                             .group_by(ProductReview.product_id))).all()
    return {pid: (_avg(avg), int(cnt)) for pid, avg, cnt in rows}


def rating_subquery():
    return (select(ProductReview.product_id.label("pid"), func.avg(ProductReview.rating).label("avg"))
            .where(ProductReview.status == "approved").group_by(ProductReview.product_id).subquery())


async def rating_summary(db: AsyncSession, product_id: int) -> dict:
    rows = (await db.execute(select(ProductReview.rating, func.count()).where(
        ProductReview.product_id == product_id, ProductReview.status == "approved").group_by(ProductReview.rating))).all()
    dist = {str(i): 0 for i in range(1, 6)}
    total = weighted = 0
    for rating, cnt in rows:
        dist[str(rating)] = int(cnt)
        total += int(cnt)
        weighted += int(rating) * int(cnt)
    return {"average": _avg(Decimal(weighted) / total) if total else None, "count": total, "distribution": dist}


async def has_purchased(db: AsyncSession, user_id: int, product_id: int) -> bool:
    return (await db.execute(select(OrderItem.id).join(Order, Order.id == OrderItem.order_id).where(
        Order.user_id == user_id, OrderItem.product_id == product_id, OrderItem.status == "delivered").limit(1))).first() is not None


# ------------------------------------------------------------------ reviews
def review_out(r: ProductReview, mine: bool = False) -> dict:
    name = (r.user.full_name or "").strip() if r.user else ""
    d = {"id": r.id, "rating": r.rating, "title": r.title, "body": r.body, "verified": r.verified,
         "author": (name.split()[0] if name else "کاربر جی‌بی استور"), "created_at": r.created_at.isoformat(),
         "reply": r.reply, "replied_at": r.replied_at.isoformat() if r.replied_at else None}
    if mine:
        d["status"] = r.status
    return d


async def upsert_review(db: AsyncSession, user_id: int, product: Product, rating: int, title: str | None, body: str | None) -> ProductReview:
    """One review per user & product; editing sends it back to moderation."""
    verified = await has_purchased(db, user_id, product.id)
    r = (await db.execute(select(ProductReview).where(ProductReview.user_id == user_id, ProductReview.product_id == product.id))).scalar_one_or_none()
    if r is None:
        r = ProductReview(user_id=user_id, product_id=product.id)
        db.add(r)
    r.rating, r.title, r.body, r.verified, r.status = rating, title, body, verified, "pending"
    await db.flush()
    await db.refresh(r, ["user"])
    return r


async def moderate_review(db: AsyncSession, r: ProductReview, admin_id: int, status: str | None, reply: str | None) -> None:
    product = await db.get(Product, r.product_id)
    if status and status != r.status:
        r.status, r.moderated_by = status, admin_id
        if status == "approved":
            await notify(db, r.user_id, "review_approved", "نظر شما منتشر شد",
                         f"نظر شما دربارهٔ «{product.title if product else ''}» پس از بررسی منتشر شد. سپاس از همراهی‌تان.",
                         f"/product/{product.slug}#reviews" if product else None, channels=("inapp",))
    if reply is not None:
        new_reply = reply.strip() or None
        if new_reply and new_reply != r.reply:
            await notify(db, r.user_id, "review_replied", "پاسخ به نظر شما",
                         f"فروشگاه به نظر شما دربارهٔ «{product.title if product else ''}» پاسخ داد.",
                         f"/product/{product.slug}#reviews" if product else None, channels=("inapp",))
        r.reply, r.replied_at = new_reply, (utcnow() if new_reply else None)


# ------------------------------------------------------------------ questions
def question_out(q: ProductQuestion, mine: bool = False) -> dict:
    name = (q.user.full_name or "").strip() if q.user else ""
    d = {"id": q.id, "question": q.question, "answer": q.answer, "author": (name.split()[0] if name else "کاربر"),
         "created_at": q.created_at.isoformat(), "answered_at": q.answered_at.isoformat() if q.answered_at else None}
    if mine:
        d["status"] = q.status
    return d


async def answer_question(db: AsyncSession, q: ProductQuestion, admin_id: int, answer: str | None, status: str | None) -> None:
    product = await db.get(Product, q.product_id)
    if answer is not None and answer.strip():
        first = q.answer is None
        q.answer, q.answered_by, q.answered_at = answer.strip(), admin_id, utcnow()
        q.status = status or "published"
        if first:
            await notify(db, q.user_id, "question_answered", "به پرسش شما پاسخ داده شد",
                         f"پرسش شما دربارهٔ «{product.title if product else ''}» پاسخ داده شد.",
                         f"/product/{product.slug}#questions" if product else None, channels=("inapp",))
    elif status:
        q.status = status


# ------------------------------------------------------------------ wishlist
async def wishlist_ids(db: AsyncSession, user_id: int) -> list[int]:
    return list((await db.execute(select(WishlistItem.product_id).where(WishlistItem.user_id == user_id)
                                  .order_by(WishlistItem.id.desc()))).scalars().all())


async def wishlist_add(db: AsyncSession, user_id: int, product_id: int) -> None:
    if not await db.get(Product, product_id):
        raise NotFound("محصول یافت نشد.")
    await db.execute(insert(WishlistItem).values(user_id=user_id, product_id=product_id)
                     .on_conflict_do_nothing(constraint="uq_wishlist_user_product"))


# ------------------------------------------------------------------ stock alerts
async def alert_add(db: AsyncSession, user_id: int, product_id: int) -> None:
    if not await db.get(Product, product_id):
        raise NotFound("محصول یافت نشد.")
    await db.execute(insert(StockAlert).values(user_id=user_id, product_id=product_id)
                     .on_conflict_do_update(constraint="uq_stock_alert_user_product", set_={"notified_at": None}))


async def dispatch_stock_alerts(db: AsyncSession, limit: int = 500) -> int:
    """Worker task: tell waiting users when a product is purchasable again (visible, active, in stock)."""
    rows = (await db.execute(select(StockAlert, Product).join(Product, Product.id == StockAlert.product_id).where(
        StockAlert.notified_at.is_(None), Product.status == "active", Product.is_visible.is_(True),
        Product.deleted_at.is_(None)).limit(limit))).unique().all()
    sent = 0
    now = utcnow()
    for alert, product in rows:
        if stock_state(product) == "out_of_stock":
            continue
        await notify(db, alert.user_id, "back_in_stock", "موجود شد!",
                     f"«{product.title}» که منتظرش بودید دوباره موجود است.", f"/product/{product.slug}",
                     channels=("inapp", "telegram", "bale"))
        alert.notified_at = now
        sent += 1
    if sent:
        logger.info("stock alerts sent", extra={"extra_data": {"count": sent}})
    return sent


def pending_filter():
    return and_(StockAlert.notified_at.is_(None))
