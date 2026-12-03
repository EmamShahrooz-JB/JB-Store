"""Public/customer endpoints of phase 3: brands, campaigns, coupons, recommendations, refund requests, tracking."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, client_ip, current_auth, optional_auth
from app.api.responses import ok, page_meta
from app.api.v1.catalog import _cards, _visible, normalize_q
from app.core.database import get_db
from app.core.errors import NotFound, RateLimited
from app.core.ratelimit import hit
from app.models import BlogPost, Brand, Campaign, Coupon, CouponUsage, Order, Product, RefundRequest
from app.schemas.serializers import dt, money
from app.services import marketing as M

router = APIRouter(tags=["marketing"])


# ------------------------------------------------------------------ brands
@router.get("/brands", summary="فهرست برندها با تعداد محصول")
async def brands(db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Brand).where(*M.brand_public_filter()).order_by(Brand.sort_order, Brand.name))).scalars().all()
    counts = dict((await db.execute(select(Product.brand_id, func.count()).where(*_visible(), Product.brand_id.is_not(None))
                                    .group_by(Product.brand_id))).all())
    return ok([M.brand_out(b, counts.get(b.id, 0)) for b in rows])


@router.get("/brands/{slug}", summary="جزئیات برند")
async def brand_detail(slug: str, db: AsyncSession = Depends(get_db)):
    b = (await db.execute(select(Brand).where(Brand.slug == slug, *M.brand_public_filter()))).scalar_one_or_none()
    if not b:
        raise NotFound("برند یافت نشد.")
    count = (await db.execute(select(func.count()).select_from(Product).where(*_visible(), Product.brand_id == b.id))).scalar_one()
    return ok({**M.brand_out(b, count), "description": b.description})


# ------------------------------------------------------------------ campaigns
@router.get("/campaigns", summary="جشنواره‌ها و کمپین‌های جاری و آینده")
async def campaigns(db: AsyncSession = Depends(get_db), home: bool = False):
    stmt = select(Campaign).where(*M.campaign_listed())
    if home:
        stmt = stmt.where(Campaign.show_on_home.is_(True))
    rows = (await db.execute(stmt.order_by(Campaign.sort_order, Campaign.starts_at.desc().nulls_last()))).scalars().all()
    if home:
        rows = [c for c in rows if M.campaign_state(c) == "live"]
    return ok([M.campaign_card(c) for c in rows])


@router.get("/campaigns/{slug}", summary="صفحهٔ فرود کمپین با محصولات")
async def campaign_detail(slug: str, db: AsyncSession = Depends(get_db)):
    c = (await db.execute(select(Campaign).where(Campaign.slug == slug, Campaign.is_active.is_(True),
                                                 Campaign.deleted_at.is_(None)))).scalar_one_or_none()
    if not c:
        raise NotFound("کمپین یافت نشد.")
    conds = []
    if c.product_ids:
        conds.append(Product.id.in_([int(i) for i in c.product_ids]))
    if c.category_ids:
        conds.append(Product.category_id.in_([int(i) for i in c.category_ids]))
    products = []
    if conds:
        rows = (await db.execute(select(Product).where(*_visible(), or_(*conds))
                                 .order_by(Product.discount_percent.desc().nulls_last(), Product.sales_count.desc()).limit(60))).unique().scalars().all()
        pos = {int(pid): i for i, pid in enumerate(c.product_ids or [])}
        rows = sorted(rows, key=lambda p: pos.get(p.id, 10_000))
        products = await _cards(db, rows)
    coupon = None
    if c.coupon_code:
        cp = (await db.execute(select(Coupon).where(Coupon.code == c.coupon_code, M.coupon_untargeted(), *M.coupon_available_clause()))).scalar_one_or_none()
        if cp:
            coupon = M.coupon_public(cp, (await M.coupon_scopes(db, [cp])).get(cp.id))
    return ok({**M.campaign_card(c), "description": c.description, "products": products, "coupon": coupon})


# ------------------------------------------------------------------ coupons
@router.get("/coupons/public", summary="کدهای تخفیف عمومی فعال")
async def public_coupons(db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Coupon).where(*M.coupon_available_clause(), Coupon.is_public.is_(True), M.coupon_untargeted())
                             .order_by(Coupon.ends_at.asc().nulls_last(), Coupon.id.desc()).limit(50))).scalars().all()
    scopes = await M.coupon_scopes(db, rows)
    return ok([M.coupon_public(c, scopes.get(c.id)) for c in rows])


@router.get("/coupons/mine", summary="کدهای قابل استفادهٔ من و تاریخچهٔ استفاده")
async def my_coupons(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db),
                     page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=50)):
    base = select(CouponUsage, Coupon.code, Order.number, Order.status).join(Coupon, Coupon.id == CouponUsage.coupon_id) \
        .join(Order, Order.id == CouponUsage.order_id).where(CouponUsage.user_id == auth.user.id)
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = (await db.execute(base.order_by(CouponUsage.id.desc()).offset((page - 1) * page_size).limit(page_size))).all()
    saved = (await db.execute(select(func.coalesce(func.sum(CouponUsage.discount_amount), 0)).where(
        CouponUsage.user_id == auth.user.id, CouponUsage.status == "consumed"))).scalar_one()
    history = [{"code": code, "order_number": number, "order_status": ostatus, "discount": money(u.discount_amount),
                "status": u.status, "created_at": dt(u.created_at)} for u, code, number, ostatus in rows]
    return ok({"available": await M.personal_coupons(db, auth.user.id), "history": history, "total_saved": money(saved)},
              page_meta(page, page_size, total))


# ------------------------------------------------------------------ recommendations
@router.get("/recommendations", summary="پیشنهادهای شخصی‌سازی‌شده")
async def recommendations(auth: Auth | None = Depends(optional_auth), db: AsyncSession = Depends(get_db),
                          seen: str | None = Query(default=None, max_length=400), limit: int = Query(8, ge=1, le=24)):
    seen_ids: list[int] = []
    for x in (seen or "").split(","):
        if x.strip().isdigit():
            seen_ids.append(int(x))
    seen_ids = seen_ids[:30]
    if auth:
        rows, basis = await M.recommended_products(db, auth.user.id, seen_ids, limit)
        coupons = [c for c in await M.personal_coupons(db, auth.user.id) if c["personal"]][:3]
    else:
        from app.api.v1.catalog import _visible as vis
        stmt = select(Product).where(*vis())
        if seen_ids:
            cats = (await db.execute(select(Product.category_id).where(Product.id.in_(seen_ids)))).scalars().all()
            cats = [c for c in cats if c]
            if cats:
                stmt = stmt.where(Product.category_id.in_(cats), Product.id.notin_(seen_ids))
        rows = (await db.execute(stmt.order_by(Product.sales_count.desc(), Product.id.desc()).limit(limit))).unique().scalars().all()
        basis, coupons = ("recent" if seen_ids else "popular"), []
    return ok({"basis": basis, "products": await _cards(db, rows), "coupons": coupons})


# ------------------------------------------------------------------ refund requests
class RefundRequestIn(BaseModel):
    order_number: str = Field(min_length=4, max_length=24)
    reason: str = Field(pattern="^(not_delivered|invalid_code|wrong_item|duplicate|other)$")
    description: str = Field(min_length=10, max_length=2000)


@router.get("/refund-requests", summary="درخواست‌های بازپرداخت من")
async def my_refund_requests(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db),
                             page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=50)):
    base = select(RefundRequest).where(RefundRequest.user_id == auth.user.id)
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = (await db.execute(base.order_by(RefundRequest.id.desc()).offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    return ok([M.refund_request_out(r) for r in rows], {**page_meta(page, page_size, total), "reasons": M.REFUND_REASONS,
                                                       "window_days": await M.refund_window_days(db)})


@router.get("/orders/{number}/refund-eligibility", summary="امکان ثبت درخواست بازپرداخت برای سفارش")
async def refund_eligibility(number: str, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    o = (await db.execute(select(Order).where(Order.number == number, Order.user_id == auth.user.id))).scalar_one_or_none()
    if not o:
        raise NotFound("سفارش یافت نشد.")
    allowed, why = await M.refund_eligibility(db, o)
    last = (await db.execute(select(RefundRequest).where(RefundRequest.order_id == o.id).order_by(RefundRequest.id.desc()).limit(1))).unique().scalar_one_or_none()
    return ok({"allowed": allowed, "reason": why, "reasons": M.REFUND_REASONS, "last_request": M.refund_request_out(last) if last else None})


@router.post("/refund-requests", summary="ثبت درخواست بازپرداخت")
async def create_refund_request(body: RefundRequestIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await hit(f"refundreq:{auth.user.id}", 5, 3600)
    r = await M.create_refund_request(db, auth.user, body.order_number.strip().upper(), body.reason, body.description)
    await db.commit()
    return ok(M.refund_request_out(r))


@router.post("/refund-requests/{number}/cancel", summary="انصراف از درخواست بازپرداخت")
async def cancel_refund_request(number: str, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    r = (await db.execute(select(RefundRequest).where(RefundRequest.number == number, RefundRequest.user_id == auth.user.id)
                          .with_for_update(of=RefundRequest))).unique().scalar_one_or_none()
    if not r:
        raise NotFound("درخواست یافت نشد.")
    if r.status == "pending":
        r.status = "cancelled"
        await db.commit()
    return ok(M.refund_request_out(r))


# ------------------------------------------------------------------ tracking (aggregated, anonymous)
class TrackIn(BaseModel):
    type: str = Field(pattern="^(product_view|blog_view|search)$")
    id: int | None = Field(default=None, ge=1)
    q: str | None = Field(default=None, max_length=100)
    results: int | None = Field(default=None, ge=0)


@router.post("/track", summary="ثبت رویداد تجمیعی (بازدید محصول و مقاله، جستجو)")
async def track(body: TrackIn, request: Request, db: AsyncSession = Depends(get_db)):
    ip = client_ip(request)
    try:
        await hit(f"track:{ip}", 120, 60)
    except RateLimited:
        return ok({"tracked": False})
    tracked = False
    try:
        if body.type in ("product_view", "blog_view") and body.id:
            await hit(f"trk:{body.type}:{ip}:{body.id}", 1, 3600)  # once per visitor per hour
            if body.type == "product_view":
                exists_ = (await db.execute(select(Product.id).where(Product.id == body.id, *_visible()))).scalar_one_or_none()
            else:
                exists_ = (await db.execute(select(BlogPost.id).where(BlogPost.id == body.id))).scalar_one_or_none()
                if exists_:
                    from sqlalchemy import update
                    await db.execute(update(BlogPost).where(BlogPost.id == body.id).values(views=BlogPost.views + 1))
            if exists_:
                await M.bump(db, body.type, str(body.id))
                tracked = True
        elif body.type == "search" and body.q:
            q = " ".join(normalize_q(body.q).lower().split())
            if 2 <= len(q) <= 100:
                await hit(f"trk:search:{ip}:{q}", 1, 600)
                await M.bump(db, "search", q)
                if body.results == 0:
                    await M.bump(db, "search_zero", q)
                tracked = True
    except RateLimited:
        tracked = False
    await db.commit()
    return ok({"tracked": tracked})
