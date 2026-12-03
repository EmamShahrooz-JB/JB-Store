"""Phase 3 services: brands, campaigns, public/personal coupons, refund requests, broadcasts, analytics, recommendations."""
from __future__ import annotations

import logging
from datetime import timedelta

from sqlalchemy import and_, case, exists, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import random_code
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.models import (
    AnalyticsDaily, Brand, Broadcast, Campaign, Coupon, CouponUsage, Order, OrderItem, Product, RefundRequest, User,
    WishlistItem,
)
from app.schemas.serializers import dt, money
from app.services import orders as order_service
from app.services.common import local_now, utcnow
from app.services.notifications import notify
from app.services.settings_service import get_setting

logger = logging.getLogger("marketing")


# ------------------------------------------------------------------ brands
def brand_out(b: Brand | None, count: int | None = None) -> dict | None:
    if b is None:
        return None
    d = {"id": b.id, "slug": b.slug, "name": b.name, "name_en": b.name_en, "logo_url": b.logo_url}
    if count is not None:
        d["product_count"] = count
    return d


def brand_admin(b: Brand, count: int = 0) -> dict:
    return {**brand_out(b, count), "description": b.description, "sort_order": b.sort_order, "is_active": b.is_active,
            "deleted": b.deleted_at is not None}


def brand_public_filter():
    return (Brand.is_active.is_(True), Brand.deleted_at.is_(None))


# ------------------------------------------------------------------ campaigns
ACCENTS = ("brand", "mint", "amber", "rose", "violet")


def campaign_state(c: Campaign) -> str:
    now = utcnow()
    if not c.is_active or c.deleted_at is not None:
        return "inactive"
    if c.starts_at and c.starts_at > now:
        return "upcoming"
    if c.ends_at and c.ends_at <= now:
        return "ended"
    return "live"


def campaign_card(c: Campaign) -> dict:
    return {"id": c.id, "slug": c.slug, "title": c.title, "subtitle": c.subtitle, "banner_url": c.banner_url, "accent": c.accent,
            "starts_at": dt(c.starts_at), "ends_at": dt(c.ends_at), "state": campaign_state(c), "coupon_code": c.coupon_code}


def campaign_admin(c: Campaign) -> dict:
    return {**campaign_card(c), "description": c.description, "product_ids": c.product_ids or [], "category_ids": c.category_ids or [],
            "show_on_home": c.show_on_home, "is_active": c.is_active, "sort_order": c.sort_order, "deleted": c.deleted_at is not None,
            "created_at": dt(c.created_at), "updated_at": dt(c.updated_at)}


def campaign_listed():
    """Live + upcoming campaigns that customers may see in listings."""
    now = utcnow()
    return (Campaign.is_active.is_(True), Campaign.deleted_at.is_(None), or_(Campaign.ends_at.is_(None), Campaign.ends_at > now))


# ------------------------------------------------------------------ coupons
def coupon_available_clause():
    now = utcnow()
    return (Coupon.is_active.is_(True), or_(Coupon.starts_at.is_(None), Coupon.starts_at <= now),
            or_(Coupon.ends_at.is_(None), Coupon.ends_at > now),
            or_(Coupon.usage_limit.is_(None), Coupon.used_count < Coupon.usage_limit))


def coupon_untargeted():
    """user_ids may be SQL NULL, JSON null or [] — all mean 'anyone'. CASE avoids jsonb_array_length on scalars."""
    return func.coalesce(case((func.jsonb_typeof(Coupon.user_ids) == "array", func.jsonb_array_length(Coupon.user_ids)), else_=0), 0) == 0


def coupon_targets(user_id: int):
    return and_(func.jsonb_typeof(Coupon.user_ids) == "array", Coupon.user_ids.contains([user_id]))


def coupon_public(c: Coupon, scope_names: list[str] | None = None) -> dict:
    """Customer-safe view: no usage counts of others, no targeted user ids."""
    return {"code": c.code, "type": c.type, "value": str(c.value.normalize()) if c.type == "percent" else money(c.value),
            "max_discount": money(c.max_discount), "min_order_amount": money(c.min_order_amount), "ends_at": dt(c.ends_at),
            "description": c.description, "scope": scope_names or [],
            "remaining": (c.usage_limit - c.used_count) if c.usage_limit is not None else None}


async def coupon_scopes(db: AsyncSession, coupons: list[Coupon]) -> dict[int, list[str]]:
    from app.models import Category
    pids = {i for c in coupons for i in (c.product_ids or [])}
    cids = {i for c in coupons for i in (c.category_ids or [])}
    pn = dict((await db.execute(select(Product.id, Product.title).where(Product.id.in_(pids)))).all()) if pids else {}
    cn = dict((await db.execute(select(Category.id, Category.name).where(Category.id.in_(cids)))).all()) if cids else {}
    return {c.id: [cn[i] for i in (c.category_ids or []) if i in cn] + [pn[i] for i in (c.product_ids or []) if i in pn] for c in coupons}


async def personal_coupons(db: AsyncSession, user_id: int) -> list[dict]:
    """Public codes + codes targeted to this user that the user can still use."""
    rows = (await db.execute(select(Coupon).where(*coupon_available_clause(), or_(
        and_(Coupon.is_public.is_(True), coupon_untargeted()), coupon_targets(user_id))).order_by(Coupon.ends_at.asc().nulls_last(), Coupon.id.desc()).limit(50))).scalars().all()
    used = dict((await db.execute(select(CouponUsage.coupon_id, func.count()).where(
        CouponUsage.user_id == user_id, CouponUsage.status.in_(("reserved", "consumed")),
        CouponUsage.coupon_id.in_([c.id for c in rows])).group_by(CouponUsage.coupon_id))).all()) if rows else {}
    scopes = await coupon_scopes(db, rows)
    out = []
    for c in rows:
        if c.per_user_limit is not None and used.get(c.id, 0) >= c.per_user_limit:
            continue
        d = coupon_public(c, scopes.get(c.id))
        d["personal"] = bool(c.user_ids)
        d["uses_left"] = (c.per_user_limit - used.get(c.id, 0)) if c.per_user_limit is not None else None
        out.append(d)
    return out


# ------------------------------------------------------------------ refund requests
REFUND_REASONS = {"not_delivered": "سفارش تحویل نشده", "invalid_code": "کد یا اکانت کار نمی‌کند",
                  "wrong_item": "محصول اشتباه تحویل شده", "duplicate": "پرداخت یا سفارش تکراری", "other": "سایر"}
REFUND_STATUS_FA = {"pending": "در حال بررسی", "approved": "تأیید و بازپرداخت شد", "rejected": "رد شد", "cancelled": "لغو شده"}
REFUNDABLE = ("paid", "processing", "failed", "completed")


def refund_request_out(r: RefundRequest, admin: bool = False) -> dict:
    o = r.order
    d = {"number": r.number, "order_number": o.number if o else None, "order_total": money(o.total) if o else None,
         "order_status": o.status if o else None, "reason": r.reason, "reason_label": REFUND_REASONS.get(r.reason, r.reason),
         "description": r.description, "status": r.status, "status_label": REFUND_STATUS_FA.get(r.status, r.status),
         "admin_note": r.admin_note, "created_at": dt(r.created_at), "resolved_at": dt(r.resolved_at)}
    if admin:
        d["user_id"] = r.user_id
    return d


async def refund_window_days(db: AsyncSession) -> int:
    cfg = await get_setting(db, "orders")
    try:
        return max(0, int(cfg.get("refund_request_days", 7)))
    except (TypeError, ValueError):
        return 7


async def refund_eligibility(db: AsyncSession, order: Order) -> tuple[bool, str | None]:
    if order.status not in REFUNDABLE:
        return False, "این سفارش در وضعیتی نیست که درخواست بازپرداخت داشته باشد."
    days = await refund_window_days(db)
    ref = order.paid_at or order.created_at
    if ref and utcnow() - ref > timedelta(days=days):
        return False, f"مهلت ثبت درخواست بازپرداخت ({days} روز پس از پرداخت) به پایان رسیده است."
    pending = (await db.execute(select(func.count()).select_from(RefundRequest).where(
        RefundRequest.order_id == order.id, RefundRequest.status == "pending"))).scalar_one()
    if pending:
        return False, "برای این سفارش یک درخواست در حال بررسی دارید."
    return True, None


async def create_refund_request(db: AsyncSession, user: User, order_number: str, reason: str, description: str) -> RefundRequest:
    order = (await db.execute(select(Order).where(Order.number == order_number, Order.user_id == user.id)
                              .with_for_update())).scalar_one_or_none()
    if not order:
        raise NotFound("سفارش یافت نشد.")
    okay, why = await refund_eligibility(db, order)
    if not okay:
        raise Conflict(why, code="refund_not_allowed")
    r = RefundRequest(number=f"R-{random_code(8, '0123456789')}", order_id=order.id, user_id=user.id, reason=reason,
                      description=description.strip())
    db.add(r)
    await db.flush()
    await order_service.add_event(db, order, actor_type="user", actor_id=user.id, note=f"درخواست بازپرداخت {r.number} ثبت شد")
    await db.refresh(r, ["order"])
    return r


async def resolve_refund_request(db: AsyncSession, number: str, *, approve: bool, note: str | None, admin_id: int) -> RefundRequest:
    r = (await db.execute(select(RefundRequest).where(RefundRequest.number == number).with_for_update(of=RefundRequest))).unique().scalar_one_or_none()
    if not r:
        raise NotFound("درخواست یافت نشد.")
    if r.status != "pending":
        raise Conflict("این درخواست قبلاً بررسی شده است.", code="already_resolved")
    order = (await db.execute(select(Order).where(Order.id == r.order_id).with_for_update())).scalar_one()
    if approve:
        refund = await order_service.refund_to_wallet(db, order, reason=f"تأیید درخواست {r.number}: {(note or REFUND_REASONS.get(r.reason, ''))[:180]}",
                                                      actor_type="admin", actor_id=admin_id)
        r.refund_id = refund.id if refund else None
        r.status = "approved"
    else:
        if not (note and note.strip()):
            raise ValidationFailed("برای رد درخواست، دلیل را برای مشتری بنویسید.", code="note_required")
        r.status = "rejected"
        await notify(db, r.user_id, "refund_request", "نتیجهٔ درخواست بازپرداخت",
                     f"درخواست {r.number} برای سفارش {order.number} رد شد. توضیح: {note.strip()[:300]}", "/account/refunds")
    r.admin_note = (note or "").strip() or None
    r.resolved_by, r.resolved_at = admin_id, utcnow()
    await db.flush()
    await db.refresh(r, ["order"])
    return r


# ------------------------------------------------------------------ broadcasts
AUDIENCES = {"all": "همهٔ کاربران", "buyers": "خریداران", "non_buyers": "کاربران بدون خرید",
             "inactive": "کاربران غیرفعال", "users": "کاربران مشخص"}
BATCH = 300


def audience_query(b_audience: str, params: dict):
    stmt = select(User.id).where(User.status == "active", User.deleted_at.is_(None))
    bought = exists().where(Order.user_id == User.id, Order.status.in_(("paid", "processing", "submitted_to_provider", "completed")))
    if b_audience == "buyers":
        stmt = stmt.where(bought)
    elif b_audience == "non_buyers":
        stmt = stmt.where(~bought)
    elif b_audience == "inactive":
        days = int(params.get("days") or 30)
        cutoff = utcnow() - timedelta(days=days)
        stmt = stmt.where(or_(User.last_login_at.is_(None), User.last_login_at < cutoff))
    elif b_audience == "users":
        stmt = stmt.where(User.id.in_([int(i) for i in (params.get("user_ids") or [])][:5000]))
    return stmt


async def audience_count(db: AsyncSession, audience: str, params: dict) -> int:
    return int((await db.execute(select(func.count()).select_from(audience_query(audience, params).subquery()))).scalar_one())


def broadcast_out(b: Broadcast) -> dict:
    return {"id": b.id, "title": b.title, "body": b.body, "link": b.link, "audience": b.audience,
            "audience_label": AUDIENCES.get(b.audience, b.audience), "audience_params": b.audience_params, "channels": b.channels,
            "status": b.status, "total": b.total, "sent": b.sent, "last_error": b.last_error, "created_at": dt(b.created_at),
            "started_at": dt(b.started_at), "finished_at": dt(b.finished_at)}


async def process_broadcast(db: AsyncSession, broadcast_id: int) -> None:
    """One batch per job run; re-enqueues itself until the audience is exhausted (resumable via cursor)."""
    from app.services import jobs
    b = (await db.execute(select(Broadcast).where(Broadcast.id == broadcast_id).with_for_update())).scalar_one_or_none()
    if not b or b.status not in ("queued", "running"):
        return
    if b.status == "queued":
        b.status, b.started_at = "running", utcnow()
    ids = (await db.execute(audience_query(b.audience, b.audience_params or {}).where(User.id > b.cursor)
                            .order_by(User.id).limit(BATCH))).scalars().all()
    channels = tuple(b.channels or ["inapp"])
    for uid in ids:
        await notify(db, uid, "broadcast", b.title, b.body, b.link, channels=channels)
    b.sent += len(ids)
    if ids:
        b.cursor = ids[-1]
    if len(ids) < BATCH:
        b.status, b.finished_at = "done", utcnow()
    else:
        await jobs.enqueue(db, "broadcast", {"broadcast_id": b.id}, unique_key=f"broadcast:{b.id}:{b.cursor}")
    await db.flush()  # the worker commits batch + progress atomically


# ------------------------------------------------------------------ analytics
METRICS = ("product_view", "blog_view", "search", "search_zero", "cart_add")


async def bump(db: AsyncSession, metric: str, key: str, n: int = 1) -> None:
    key = (key or "").strip()[:120]
    if not key or metric not in METRICS:
        return
    stmt = pg_insert(AnalyticsDaily).values(day=local_now().date(), metric=metric, key=key, count=n)
    await db.execute(stmt.on_conflict_do_update(index_elements=["day", "metric", "key"],
                                                set_={"count": AnalyticsDaily.count + n}))


# ------------------------------------------------------------------ recommendations
async def recommended_products(db: AsyncSession, user_id: int, seen_ids: list[int], limit: int = 12) -> tuple[list[Product], str]:
    from app.api.v1.catalog import _visible
    bought = set((await db.execute(select(OrderItem.product_id).join(Order, Order.id == OrderItem.order_id).where(
        Order.user_id == user_id, Order.status.in_(("paid", "processing", "submitted_to_provider", "completed"))))).scalars().all())
    wished = set((await db.execute(select(WishlistItem.product_id).where(WishlistItem.user_id == user_id))).scalars().all())
    signal_ids = list(bought | wished | set(seen_ids))
    cats: list[int] = []
    if signal_ids:
        cats = [c for c in (await db.execute(select(Product.category_id).where(Product.id.in_(signal_ids))
                                              .group_by(Product.category_id).order_by(func.count().desc()))).scalars().all() if c]
    exclude = bought | set(seen_ids[:20])
    stmt = select(Product).where(*_visible())
    if exclude:
        stmt = stmt.where(Product.id.notin_(exclude))
    related: list[Product] = []
    if cats:
        related = list((await db.execute(stmt.where(Product.category_id.in_(cats[:5])).order_by(Product.sales_count.desc(), Product.id.desc())
                                         .limit(limit))).unique().scalars().all())
    if len(related) >= limit:
        return related, ("history" if bought or wished else "recent")
    # Top up with bestsellers so a small category still yields a full, personalised-first row.
    filler_stmt = stmt.where(Product.id.notin_([p.id for p in related])) if related else stmt
    filler = list((await db.execute(filler_stmt.order_by(Product.sales_count.desc(), Product.id.desc())
                                    .limit(limit - len(related)))).unique().scalars().all())
    if not related:
        return filler, "popular"
    return related + filler, ("history" if bought or wished else "recent")

