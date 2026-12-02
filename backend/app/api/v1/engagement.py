"""Reviews & ratings, product Q&A, wishlist and back-in-stock alerts (customer side)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, current_auth, optional_auth
from app.api.responses import ok, page_meta
from app.api.v1.catalog import _cards, _visible
from app.core.database import get_db
from app.core.errors import NotFound
from app.core.ratelimit import hit
from app.models import Product, ProductQuestion, ProductReview, StockAlert, WishlistItem
from app.services import engagement

router = APIRouter(tags=["engagement"])


async def _product(db: AsyncSession, slug: str) -> Product:
    p = (await db.execute(select(Product).where(Product.slug == slug, *_visible()))).unique().scalar_one_or_none()
    if not p:
        raise NotFound("محصول یافت نشد.")
    return p


def _clean(v: str | None) -> str | None:
    if v is None:
        return None
    v = " ".join(v.replace("\r", "").split(" ")).strip()
    return v or None


class ReviewIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    title: str | None = Field(default=None, max_length=120)
    body: str | None = Field(default=None, max_length=3000)
    _c = field_validator("title", "body")(lambda cls, v: _clean(v))


class QuestionIn(BaseModel):
    question: str = Field(min_length=5, max_length=600)
    _c = field_validator("question")(lambda cls, v: _clean(v) or "")


class ProductRef(BaseModel):
    product_id: int = Field(ge=1)


# ------------------------------------------------------------------ reviews
@router.get("/products/{slug}/reviews", summary="نظرات تأییدشدهٔ محصول + خلاصهٔ امتیاز")
async def list_reviews(slug: str, db: AsyncSession = Depends(get_db), auth: Auth | None = Depends(optional_auth),
                       rating: int | None = Query(default=None, ge=1, le=5), verified: bool = False,
                       sort: str = Query(default="newest", pattern="^(newest|highest|lowest)$"),
                       page: int = Query(1, ge=1, le=500), page_size: int = Query(10, ge=1, le=30)):
    p = await _product(db, slug)
    stmt = select(ProductReview).where(ProductReview.product_id == p.id, ProductReview.status == "approved")
    if rating:
        stmt = stmt.where(ProductReview.rating == rating)
    if verified:
        stmt = stmt.where(ProductReview.verified.is_(True))
    order = {"newest": ProductReview.id.desc(), "highest": ProductReview.rating.desc(), "lowest": ProductReview.rating.asc()}[sort]
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(order, ProductReview.id.desc()).offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    return ok({"summary": await engagement.rating_summary(db, p.id), "items": [engagement.review_out(r) for r in rows]},
              page_meta(page, page_size, total))


@router.post("/products/{slug}/reviews", summary="ثبت/ویرایش نظر (پس از بررسی منتشر می‌شود)")
async def post_review(slug: str, body: ReviewIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await hit(f"review:{auth.user.id}", 10, 3600)
    p = await _product(db, slug)
    r = await engagement.upsert_review(db, auth.user.id, p, body.rating, body.title, body.body)
    await db.commit()
    return ok(engagement.review_out(r, mine=True))


# ------------------------------------------------------------------ questions
@router.get("/products/{slug}/questions", summary="پرسش‌وپاسخ منتشرشدهٔ محصول")
async def list_questions(slug: str, db: AsyncSession = Depends(get_db), page: int = Query(1, ge=1, le=500),
                         page_size: int = Query(10, ge=1, le=30)):
    p = await _product(db, slug)
    stmt = select(ProductQuestion).where(ProductQuestion.product_id == p.id, ProductQuestion.status == "published")
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(ProductQuestion.id.desc()).offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    return ok([engagement.question_out(q) for q in rows], page_meta(page, page_size, total))


@router.post("/products/{slug}/questions", summary="ثبت پرسش دربارهٔ محصول")
async def post_question(slug: str, body: QuestionIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await hit(f"question:{auth.user.id}", 10, 3600)
    p = await _product(db, slug)
    q = ProductQuestion(product_id=p.id, user_id=auth.user.id, question=body.question)
    db.add(q)
    await db.flush()
    await db.refresh(q, ["user"])
    await db.commit()
    return ok(engagement.question_out(q, mine=True))


@router.get("/products/{slug}/me", summary="وضعیت کاربر برای این محصول (علاقه‌مندی، اطلاع‌رسانی، نظر)")
async def product_me(slug: str, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    p = await _product(db, slug)
    uid = auth.user.id
    wish = (await db.execute(select(WishlistItem.id).where(WishlistItem.user_id == uid, WishlistItem.product_id == p.id))).first()
    alert = (await db.execute(select(StockAlert).where(StockAlert.user_id == uid, StockAlert.product_id == p.id))).scalar_one_or_none()
    review = (await db.execute(select(ProductReview).where(ProductReview.user_id == uid, ProductReview.product_id == p.id))).unique().scalar_one_or_none()
    questions = (await db.execute(select(ProductQuestion).where(ProductQuestion.user_id == uid, ProductQuestion.product_id == p.id,
                                                                ProductQuestion.status == "pending"))).unique().scalars().all()
    return ok({"wishlisted": wish is not None, "stock_alert": alert is not None and alert.notified_at is None,
               "purchased": await engagement.has_purchased(db, uid, p.id),
               "review": engagement.review_out(review, mine=True) if review else None,
               "pending_questions": [engagement.question_out(q, mine=True) for q in questions]})


# ------------------------------------------------------------------ wishlist
@router.get("/wishlist", summary="فهرست علاقه‌مندی‌ها با قیمت زنده")
async def wishlist(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    ids = await engagement.wishlist_ids(db, auth.user.id)
    rows = (await db.execute(select(Product).where(Product.id.in_(ids), Product.deleted_at.is_(None)))).unique().scalars().all() if ids else []
    by_id = {c["id"]: c for c in await _cards(db, rows)}
    visible = {p.id for p in rows if p.status == "active" and p.is_visible}
    return ok([{**by_id[i], "listed": i in visible} for i in ids if i in by_id])


@router.get("/wishlist/ids", summary="شناسهٔ محصولات علاقه‌مندی")
async def wishlist_ids(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    return ok(await engagement.wishlist_ids(db, auth.user.id))


@router.post("/wishlist", summary="افزودن به علاقه‌مندی‌ها")
async def wishlist_add(body: ProductRef, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await hit(f"wish:{auth.user.id}", 120, 3600)
    await engagement.wishlist_add(db, auth.user.id, body.product_id)
    await db.commit()
    return ok({"product_id": body.product_id, "wishlisted": True})


@router.delete("/wishlist/{product_id}", summary="حذف از علاقه‌مندی‌ها")
async def wishlist_remove(product_id: int, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    row = (await db.execute(select(WishlistItem).where(WishlistItem.user_id == auth.user.id, WishlistItem.product_id == product_id))).scalar_one_or_none()
    if row:
        await db.delete(row)
        await db.commit()
    return ok({"product_id": product_id, "wishlisted": False})


# ------------------------------------------------------------------ stock alerts
@router.get("/stock-alerts", summary="اطلاع‌رسانی‌های موجودی من")
async def stock_alerts(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    alerts = (await db.execute(select(StockAlert).where(StockAlert.user_id == auth.user.id).order_by(StockAlert.id.desc()))).scalars().all()
    ids = [a.product_id for a in alerts]
    rows = (await db.execute(select(Product).where(Product.id.in_(ids), Product.deleted_at.is_(None)))).unique().scalars().all() if ids else []
    by_id = {c["id"]: c for c in await _cards(db, rows)}
    return ok([{"product": by_id[a.product_id], "created_at": a.created_at.isoformat(),
                "notified_at": a.notified_at.isoformat() if a.notified_at else None} for a in alerts if a.product_id in by_id])


@router.post("/stock-alerts", summary="«موجود شد خبرم کن»")
async def stock_alert_add(body: ProductRef, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await hit(f"alert:{auth.user.id}", 60, 3600)
    await engagement.alert_add(db, auth.user.id, body.product_id)
    await db.commit()
    return ok({"product_id": body.product_id, "stock_alert": True})


@router.delete("/stock-alerts/{product_id}", summary="لغو اطلاع‌رسانی موجودی")
async def stock_alert_remove(product_id: int, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    row = (await db.execute(select(StockAlert).where(StockAlert.user_id == auth.user.id, StockAlert.product_id == product_id))).scalar_one_or_none()
    if row:
        await db.delete(row)
        await db.commit()
    return ok({"product_id": product_id, "stock_alert": False})
