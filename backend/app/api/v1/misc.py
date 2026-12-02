"""Coupons, loyalty, notifications, affiliate, health."""
from __future__ import annotations

from decimal import Decimal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, client_ip, current_auth
from app.api.responses import ok, page_meta
from app.core.database import get_db
from app.models import Affiliate, AffiliateCommission, AffiliatePayout, LoyaltyTransaction, Notification
from app.schemas import serializers as S
from app.services import affiliates, cart as cart_service, coupons, loyalty
from app.services import health as health_service
from app.services.common import utcnow
from app.services.settings_service import get_setting

router = APIRouter()


class CouponCheck(BaseModel):
    code: str = Field(min_length=2, max_length=40)


@router.post("/coupons/validate", tags=["coupons"], summary="بررسی کد تخفیف روی سبد فعلی")
async def validate_coupon(body: CouponCheck, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    cart = await cart_service.get_cart(db, auth.user.id)
    s = await cart_service.summarize(db, cart, auth.user.id)
    c = await coupons.find(db, body.code)
    lines = [coupons.Line(l.product.id, l.product.category_id, l.line_total) for l in s.lines if l.available]
    discount = await coupons.evaluate(db, c, auth.user.id, lines, s.subtotal)
    await db.commit()
    return ok({"code": c.code, "discount": S.money(discount)})


@router.get("/loyalty", tags=["loyalty"], summary="باشگاه مشتریان")
async def loyalty_info(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    acc = await loyalty.get_account(db, auth.user.id)
    cfg = await get_setting(db, "loyalty")
    tier = loyalty.tier_for(acc.lifetime_points, cfg)
    tiers = sorted(cfg.get("tiers", []), key=lambda t: t["min_points"])
    nxt = next((t for t in tiers if t["min_points"] > acc.lifetime_points), None)
    history = (await db.execute(select(LoyaltyTransaction).where(LoyaltyTransaction.account_id == acc.id)
                                .order_by(LoyaltyTransaction.id.desc()).limit(50))).scalars().all()
    await db.commit()
    return ok({"points": acc.points, "lifetime_points": acc.lifetime_points, "tier": tier, "next_tier": nxt, "tiers": tiers,
               "rules": {k: cfg.get(k) for k in ("enabled", "points_per_10000_toman", "point_value_toman", "min_redeem_points", "max_redeem_percent")},
               "history": [{"points": h.points, "reason": h.reason, "description": h.description, "created_at": S.dt(h.created_at)} for h in history]})


@router.get("/notifications", tags=["notifications"])
async def notifications(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db),
                        page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=50)):
    stmt = select(Notification).where(Notification.user_id == auth.user.id, Notification.channel == "inapp")
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    unread = (await db.execute(select(func.count()).select_from(stmt.where(Notification.read_at.is_(None)).subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(Notification.id.desc()).offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return ok([S.notification(n) for n in rows], {**page_meta(page, page_size, total), "unread": unread})


@router.post("/notifications/read-all", tags=["notifications"])
async def read_all(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await db.execute(update(Notification).where(Notification.user_id == auth.user.id, Notification.read_at.is_(None)).values(read_at=utcnow()))
    await db.commit()
    return ok()


# ------------------------------------------------------------------ affiliate
class PayoutIn(BaseModel):
    amount: Decimal = Field(gt=0, decimal_places=0)
    iban: str = Field(min_length=26, max_length=34)


class ClickIn(BaseModel):
    code: str = Field(min_length=4, max_length=24)
    landing: str | None = Field(default=None, max_length=300)


@router.get("/affiliate", tags=["affiliate"], summary="وضعیت همکاری در فروش")
async def affiliate_info(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    aff = (await db.execute(select(Affiliate).where(Affiliate.user_id == auth.user.id))).scalar_one_or_none()
    if not aff:
        return ok({"joined": False})
    comms = (await db.execute(select(AffiliateCommission).where(AffiliateCommission.affiliate_id == aff.id)
                              .order_by(AffiliateCommission.id.desc()).limit(50))).scalars().all()
    payouts = (await db.execute(select(AffiliatePayout).where(AffiliatePayout.affiliate_id == aff.id)
                                .order_by(AffiliatePayout.id.desc()).limit(50))).scalars().all()
    return ok({"joined": True, "code": aff.code, "commission_percent": str(aff.commission_percent), "clicks": aff.clicks,
               "stats": await affiliates.stats(db, aff),
               "commissions": [{"amount": S.money(c.amount), "status": c.status, "created_at": S.dt(c.created_at)} for c in comms],
               "payouts": [{"amount": S.money(p.amount), "status": p.status, "iban": p.iban[:6] + "…" + p.iban[-4:],
                            "created_at": S.dt(p.created_at)} for p in payouts]})


@router.post("/affiliate/join", tags=["affiliate"])
async def affiliate_join(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    aff = await affiliates.join(db, auth.user)
    await db.commit()
    return ok({"code": aff.code})


@router.post("/affiliate/payouts", tags=["affiliate"], summary="درخواست تسویه کمیسیون")
async def affiliate_payout(body: PayoutIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    p = await affiliates.request_payout(db, auth.user, body.amount, body.iban)
    await db.commit()
    return ok({"id": p.id, "status": p.status})


@router.post("/affiliate/click", tags=["affiliate"], summary="ثبت بازدید از لینک معرف")
async def affiliate_click(body: ClickIn, request: Request, db: AsyncSession = Depends(get_db)):
    valid = await affiliates.track_click(db, body.code, client_ip(request), body.landing)
    await db.commit()
    return ok({"valid": valid})


class AskIn(BaseModel):
    question: str = Field(min_length=3, max_length=1000)


@router.post("/assistant/ask", tags=["ai"], summary="پاسخ اولیه هوش مصنوعی به سؤال مشتری")
async def assistant(body: AskIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    from app.core.ratelimit import hit
    from app.models import Product
    from app.services import ai
    await hit(f"ai:{auth.user.id}", 10, 3600)
    titles = (await db.execute(select(Product.title).where(Product.status == "active", Product.is_visible.is_(True),
                                                           Product.deleted_at.is_(None)).limit(80))).scalars().all()
    answer = await ai.answer_customer(body.question, "، ".join(titles))
    return ok({"answer": answer, "note": "این پاسخ خودکار است؛ برای پیگیری دقیق تیکت ثبت کنید."})


@router.get("/health", tags=["health"], summary="سلامت سرویس‌ها")
async def health():
    return ok(await health_service.check())
