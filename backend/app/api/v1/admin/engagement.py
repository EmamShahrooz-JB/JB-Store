"""Moderation of reviews and product questions."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, require_perm
from app.api.responses import ok, page_meta
from app.api.v1.admin.common import log
from app.core.database import get_db
from app.core.errors import NotFound
from app.models import Product, ProductQuestion, ProductReview, StockAlert, User
from app.schemas import serializers as S
from app.services import engagement

router = APIRouter()
PERM = require_perm("reviews.manage")


def _admin_review(r: ProductReview, product: Product, phone: str) -> dict:
    return {**engagement.review_out(r, mine=True), "user_id": r.user_id, "phone": phone, "updated_at": S.dt(r.updated_at),
            "product": {"id": product.id, "slug": product.slug, "title": product.title}}


def _admin_question(q: ProductQuestion, product: Product, phone: str) -> dict:
    return {**engagement.question_out(q, mine=True), "user_id": q.user_id, "phone": phone,
            "product": {"id": product.id, "slug": product.slug, "title": product.title}}


@router.get("/engagement/summary")
async def summary(auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    pr = (await db.execute(select(func.count()).where(ProductReview.status == "pending"))).scalar_one()
    pq = (await db.execute(select(func.count()).where(ProductQuestion.status == "pending"))).scalar_one()
    wa = (await db.execute(select(func.count()).where(StockAlert.notified_at.is_(None)))).scalar_one()
    return ok({"pending_reviews": pr, "pending_questions": pq, "waiting_stock_alerts": wa})


@router.get("/reviews")
async def list_reviews(auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db),
                       status: str | None = Query(default=None, pattern="^(pending|approved|rejected)$"),
                       rating: int | None = Query(default=None, ge=1, le=5), q: str | None = Query(default=None, max_length=80),
                       page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    stmt = (select(ProductReview, Product, User.phone).join(Product, Product.id == ProductReview.product_id)
            .join(User, User.id == ProductReview.user_id))
    if status:
        stmt = stmt.where(ProductReview.status == status)
    if rating:
        stmt = stmt.where(ProductReview.rating == rating)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Product.title.ilike(like), ProductReview.body.ilike(like), ProductReview.title.ilike(like), User.phone.ilike(like)))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(ProductReview.id.desc()).offset((page - 1) * page_size).limit(page_size))).unique().all()
    return ok([_admin_review(r, p, phone) for r, p, phone in rows], page_meta(page, page_size, total))


class ReviewModerate(BaseModel):
    status: str | None = Field(default=None, pattern="^(pending|approved|rejected)$")
    reply: str | None = Field(default=None, max_length=3000)


@router.patch("/reviews/{review_id}")
async def moderate_review(review_id: int, body: ReviewModerate, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    r = (await db.execute(select(ProductReview).where(ProductReview.id == review_id))).unique().scalar_one_or_none()
    if not r:
        raise NotFound("نظر یافت نشد.")
    before = {"status": r.status, "reply": r.reply}
    await engagement.moderate_review(db, r, auth.user.id, body.status, body.reply)
    await log(db, request, auth, "review.moderate", "product_review", r.id, before, {"status": r.status, "reply": r.reply})
    await db.commit()
    return ok({"id": r.id, "status": r.status, "reply": r.reply})


@router.get("/questions")
async def list_questions(auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db),
                         status: str | None = Query(default=None, pattern="^(pending|published|rejected)$"),
                         q: str | None = Query(default=None, max_length=80), page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    stmt = (select(ProductQuestion, Product, User.phone).join(Product, Product.id == ProductQuestion.product_id)
            .join(User, User.id == ProductQuestion.user_id))
    if status:
        stmt = stmt.where(ProductQuestion.status == status)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Product.title.ilike(like), ProductQuestion.question.ilike(like), User.phone.ilike(like)))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(ProductQuestion.id.desc()).offset((page - 1) * page_size).limit(page_size))).unique().all()
    return ok([_admin_question(x, p, phone) for x, p, phone in rows], page_meta(page, page_size, total))


class QuestionModerate(BaseModel):
    answer: str | None = Field(default=None, max_length=3000)
    status: str | None = Field(default=None, pattern="^(pending|published|rejected)$")


@router.patch("/questions/{question_id}")
async def moderate_question(question_id: int, body: QuestionModerate, request: Request, auth: Auth = Depends(PERM),
                            db: AsyncSession = Depends(get_db)):
    q = (await db.execute(select(ProductQuestion).where(ProductQuestion.id == question_id))).unique().scalar_one_or_none()
    if not q:
        raise NotFound("پرسش یافت نشد.")
    before = {"status": q.status, "answer": q.answer}
    await engagement.answer_question(db, q, auth.user.id, body.answer, body.status)
    await log(db, request, auth, "question.moderate", "product_question", q.id, before, {"status": q.status, "answer": q.answer})
    await db.commit()
    return ok({"id": q.id, "status": q.status, "answer": q.answer})
