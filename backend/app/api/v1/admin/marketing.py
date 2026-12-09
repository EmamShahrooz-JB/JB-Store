"""Phase 3 console APIs: brands, campaigns, refund requests, payments, inventory, menus, broadcasts, behavior, files."""
from __future__ import annotations

import os
import re
import shutil
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, require_any_perm, require_perm
from app.api.responses import ok, page_meta
from app.api.v1.admin.common import log
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.models import (
    AnalyticsDaily, BlogPost, Brand, Broadcast, Campaign, Cart, CartItem, Category, Coupon, Order, Payment, PaymentEvent,
    Product, ProductImage, ProductVariant, RefundRequest, StockAlert, SystemSetting, User, UserActivity,
)
from app.schemas import settings_schemas
from app.schemas.serializers import dt, money
from app.services import blog, jobs, sms
from app.services import marketing as M
from app.services.common import local_now, utcnow
from app.services.settings_service import get_setting, set_setting
from app.services import file_store
from app.services.uploads import save_upload

router = APIRouter()


def _slug(v: str | None) -> str | None:
    if v in (None, ""):
        return None
    v = blog.slugify(v, 80)
    if not v or not blog.SLUG_RE.match(v):
        raise ValueError("نامک فقط حروف فارسی/انگلیسی کوچک، عدد و خط تیره.")
    return v


# ================================================================== brands (products.manage)
class BrandIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    name_en: str | None = Field(default=None, max_length=80)
    slug: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=5000)
    logo_url: str | None = Field(default=None, max_length=500)
    sort_order: int = Field(default=0, ge=0, le=9999)
    is_active: bool = True

    @field_validator("slug")
    @classmethod
    def _s(cls, v):
        return _slug(v)

    @field_validator("logo_url")
    @classmethod
    def _u(cls, v):
        return blog.safe_url(v)


PRODUCTS = require_perm("products.manage")


@router.get("/brands")
async def list_brands(auth: Auth = Depends(PRODUCTS), db: AsyncSession = Depends(get_db), deleted: bool = False):
    stmt = select(Brand).where(Brand.deleted_at.is_not(None) if deleted else Brand.deleted_at.is_(None))
    rows = (await db.execute(stmt.order_by(Brand.sort_order, Brand.name))).scalars().all()
    counts = dict((await db.execute(select(Product.brand_id, func.count()).where(Product.deleted_at.is_(None), Product.brand_id.is_not(None))
                                    .group_by(Product.brand_id))).all())
    return ok([M.brand_admin(b, counts.get(b.id, 0)) for b in rows])


async def _save_brand(db, b: Brand, body: BrandIn) -> None:
    data = body.model_dump()
    data["slug"] = data["slug"] or blog.slugify(body.name_en or body.name, 80)
    if not data["slug"]:
        raise ValidationFailed("نامک معتبر نیست.")
    clash = (await db.execute(select(Brand.id).where(Brand.slug == data["slug"], Brand.id != (b.id or 0)))).scalar_one_or_none()
    if clash:
        raise Conflict("این نامک قبلاً برای برند دیگری استفاده شده است.", code="slug_taken")
    for k, v in data.items():
        setattr(b, k, v)


@router.post("/brands")
async def create_brand(body: BrandIn, request: Request, auth: Auth = Depends(PRODUCTS), db: AsyncSession = Depends(get_db)):
    b = Brand()
    await _save_brand(db, b, body)
    db.add(b)
    await db.flush()
    await log(db, request, auth, "brand.create", "brand", b.id, None, {"name": b.name, "slug": b.slug})
    await db.commit()
    return ok(M.brand_admin(b))


@router.put("/brands/{bid}")
async def update_brand(bid: int, body: BrandIn, request: Request, auth: Auth = Depends(PRODUCTS), db: AsyncSession = Depends(get_db)):
    b = await db.get(Brand, bid)
    if not b:
        raise NotFound("برند یافت نشد.")
    before = M.brand_admin(b)
    await _save_brand(db, b, body)
    await log(db, request, auth, "brand.update", "brand", bid, before, body.model_dump())
    await db.commit()
    return ok(M.brand_admin(b))


@router.delete("/brands/{bid}", summary="حذف نرم برند (محصولات حفظ می‌شوند)")
async def delete_brand(bid: int, request: Request, auth: Auth = Depends(PRODUCTS), db: AsyncSession = Depends(get_db)):
    b = await db.get(Brand, bid)
    if not b:
        raise NotFound("برند یافت نشد.")
    b.deleted_at = b.deleted_at or utcnow()
    await log(db, request, auth, "brand.delete", "brand", bid, {"name": b.name}, None)
    await db.commit()
    return ok({"deleted": True})


@router.post("/brands/{bid}/restore")
async def restore_brand(bid: int, request: Request, auth: Auth = Depends(PRODUCTS), db: AsyncSession = Depends(get_db)):
    b = await db.get(Brand, bid)
    if not b:
        raise NotFound("برند یافت نشد.")
    b.deleted_at = None
    await log(db, request, auth, "brand.restore", "brand", bid, None, {"name": b.name})
    await db.commit()
    return ok(M.brand_admin(b))


# ================================================================== campaigns (coupons.manage)
class CampaignIn(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    slug: str | None = Field(default=None, max_length=80)
    subtitle: str | None = Field(default=None, max_length=300)
    description: str | None = Field(default=None, max_length=20000)
    banner_url: str | None = Field(default=None, max_length=500)
    accent: str = Field(default="brand", pattern="^(brand|mint|amber|rose|violet)$")
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    product_ids: list[int] = Field(default_factory=list, max_length=60)
    category_ids: list[int] = Field(default_factory=list, max_length=20)
    coupon_code: str | None = Field(default=None, max_length=40)
    show_on_home: bool = True
    is_active: bool = True
    sort_order: int = Field(default=0, ge=0, le=9999)

    @field_validator("slug")
    @classmethod
    def _s(cls, v):
        return _slug(v)

    @field_validator("banner_url")
    @classmethod
    def _u(cls, v):
        return blog.safe_url(v)

    @model_validator(mode="after")
    def _check(self):
        for f in ("starts_at", "ends_at"):
            v = getattr(self, f)
            if v is not None and v.tzinfo is None:
                raise ValueError("تاریخ باید منطقهٔ زمانی داشته باشد.")
        if self.starts_at and self.ends_at and self.ends_at <= self.starts_at:
            raise ValueError("پایان کمپین باید بعد از شروع آن باشد.")
        self.product_ids = list(dict.fromkeys(self.product_ids))
        self.category_ids = list(dict.fromkeys(self.category_ids))
        self.coupon_code = (self.coupon_code or "").strip().upper() or None
        return self


COUPONS = require_perm("coupons.manage")


@router.get("/campaigns")
async def list_campaigns(auth: Auth = Depends(COUPONS), db: AsyncSession = Depends(get_db), deleted: bool = False):
    stmt = select(Campaign).where(Campaign.deleted_at.is_not(None) if deleted else Campaign.deleted_at.is_(None))
    rows = (await db.execute(stmt.order_by(Campaign.sort_order, Campaign.id.desc()))).scalars().all()
    return ok([M.campaign_admin(c) for c in rows])


@router.get("/campaigns/{cid}")
async def get_campaign(cid: int, auth: Auth = Depends(COUPONS), db: AsyncSession = Depends(get_db)):
    c = await db.get(Campaign, cid)
    if not c:
        raise NotFound("کمپین یافت نشد.")
    return ok(M.campaign_admin(c))


async def _save_campaign(db, c: Campaign, body: CampaignIn) -> None:
    data = body.model_dump()
    data["slug"] = data["slug"] or blog.slugify(body.title, 80)
    clash = (await db.execute(select(Campaign.id).where(Campaign.slug == data["slug"], Campaign.id != (c.id or 0)))).scalar_one_or_none()
    if clash:
        raise Conflict("این نامک قبلاً برای کمپین دیگری استفاده شده است.", code="slug_taken")
    if body.product_ids:
        found = set((await db.execute(select(Product.id).where(Product.id.in_(body.product_ids), Product.deleted_at.is_(None)))).scalars().all())
        missing = [i for i in body.product_ids if i not in found]
        if missing:
            raise ValidationFailed(f"محصول(های) {missing[:5]} یافت نشد.", code="product_missing")
    if body.category_ids:
        found = set((await db.execute(select(Category.id).where(Category.id.in_(body.category_ids)))).scalars().all())
        if len(found) != len(body.category_ids):
            raise ValidationFailed("یکی از دسته‌ها یافت نشد.", code="category_missing")
    if body.coupon_code:
        if not (await db.execute(select(Coupon.id).where(Coupon.code == body.coupon_code))).scalar_one_or_none():
            raise ValidationFailed("کد تخفیف واردشده وجود ندارد. ابتدا آن را در بخش کدهای تخفیف بسازید.", code="coupon_missing")
        if not (await db.execute(select(Coupon.id).where(Coupon.code == body.coupon_code, M.coupon_untargeted()))).scalar_one_or_none():
            raise ValidationFailed("کد تخفیف اختصاصی (مخصوص کاربران مشخص) را نمی‌توان در کمپین عمومی نمایش داد.", code="coupon_targeted")
    if not body.product_ids and not body.category_ids:
        raise ValidationFailed("حداقل یک محصول یا دسته برای کمپین انتخاب کنید.", code="campaign_empty")
    for k, v in data.items():
        setattr(c, k, v)


@router.post("/campaigns")
async def create_campaign(body: CampaignIn, request: Request, auth: Auth = Depends(COUPONS), db: AsyncSession = Depends(get_db)):
    c = Campaign(created_by=auth.user.id)
    await _save_campaign(db, c, body)
    db.add(c)
    await db.flush()
    await log(db, request, auth, "campaign.create", "campaign", c.id, None, {"title": c.title, "slug": c.slug})
    await db.commit()
    await db.refresh(c)
    return ok(M.campaign_admin(c))


@router.put("/campaigns/{cid}")
async def update_campaign(cid: int, body: CampaignIn, request: Request, auth: Auth = Depends(COUPONS), db: AsyncSession = Depends(get_db)):
    c = await db.get(Campaign, cid)
    if not c:
        raise NotFound("کمپین یافت نشد.")
    before = M.campaign_admin(c)
    await _save_campaign(db, c, body)
    await log(db, request, auth, "campaign.update", "campaign", cid, {k: before[k] for k in ("title", "state", "starts_at", "ends_at")},
              {"title": body.title, "starts_at": dt(body.starts_at), "ends_at": dt(body.ends_at)})
    await db.commit()
    await db.refresh(c)
    return ok(M.campaign_admin(c))


@router.delete("/campaigns/{cid}")
async def delete_campaign(cid: int, request: Request, auth: Auth = Depends(COUPONS), db: AsyncSession = Depends(get_db)):
    c = await db.get(Campaign, cid)
    if not c:
        raise NotFound("کمپین یافت نشد.")
    c.deleted_at = c.deleted_at or utcnow()
    await log(db, request, auth, "campaign.delete", "campaign", cid, {"title": c.title}, None)
    await db.commit()
    return ok({"deleted": True})


@router.post("/campaigns/{cid}/restore")
async def restore_campaign(cid: int, request: Request, auth: Auth = Depends(COUPONS), db: AsyncSession = Depends(get_db)):
    c = await db.get(Campaign, cid)
    if not c:
        raise NotFound("کمپین یافت نشد.")
    c.deleted_at = None
    await log(db, request, auth, "campaign.restore", "campaign", cid, None, {"title": c.title})
    await db.commit()
    await db.refresh(c)
    return ok(M.campaign_admin(c))


# ================================================================== refund requests
@router.get("/refund-requests")
async def list_refund_requests(auth: Auth = Depends(require_perm("orders.view")), db: AsyncSession = Depends(get_db),
                               status: str | None = Query(default=None, pattern="^(pending|approved|rejected|cancelled)$"),
                               q: str | None = Query(default=None, max_length=40), page: int = Query(1, ge=1),
                               page_size: int = Query(20, ge=1, le=100)):
    stmt = select(RefundRequest, User.phone, User.full_name).join(User, User.id == RefundRequest.user_id) \
        .join(Order, Order.id == RefundRequest.order_id)
    if status:
        stmt = stmt.where(RefundRequest.status == status)
    if q and q.strip():
        t = q.strip()
        stmt = stmt.where(or_(RefundRequest.number.ilike(f"%{t}%"), Order.number.ilike(f"%{t}%"), User.phone.ilike(f"%{t}%")))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(RefundRequest.status != "pending", RefundRequest.id.desc())
                             .offset((page - 1) * page_size).limit(page_size))).unique().all()
    counts = dict((await db.execute(select(RefundRequest.status, func.count()).group_by(RefundRequest.status))).all())
    data = [{**M.refund_request_out(r, admin=True), "phone": phone, "full_name": name} for r, phone, name in rows]
    return ok(data, {**page_meta(page, page_size, total), "counts": counts})


class ResolveIn(BaseModel):
    note: str | None = Field(default=None, max_length=1000)


@router.post("/refund-requests/{number}/approve", summary="تأیید درخواست و بازپرداخت کامل به کیف پول")
async def approve_refund_request(number: str, body: ResolveIn, request: Request, auth: Auth = Depends(require_perm("finance.manage")),
                                 db: AsyncSession = Depends(get_db)):
    r = await M.resolve_refund_request(db, number, approve=True, note=body.note, admin_id=auth.user.id)
    await log(db, request, auth, "refund_request.approve", "refund_request", number, {"status": "pending"},
              {"status": r.status, "order": r.order.number, "amount": str(r.order.total)})
    await db.commit()
    return ok(M.refund_request_out(r, admin=True))


@router.post("/refund-requests/{number}/reject")
async def reject_refund_request(number: str, body: ResolveIn, request: Request, auth: Auth = Depends(require_perm("finance.manage")),
                                db: AsyncSession = Depends(get_db)):
    r = await M.resolve_refund_request(db, number, approve=False, note=body.note, admin_id=auth.user.id)
    await log(db, request, auth, "refund_request.reject", "refund_request", number, {"status": "pending"}, {"status": r.status, "note": r.admin_note})
    await db.commit()
    return ok(M.refund_request_out(r, admin=True))


# ================================================================== payments (finance.view)
def _payment_row(p: Payment, number: str | None, phone: str | None) -> dict:
    return {"id": str(p.public_id), "purpose": p.purpose, "gateway": p.gateway, "amount": money(p.amount), "status": p.status,
            "authority": p.authority, "ref_id": p.ref_id, "card_pan": p.card_pan, "channel": p.channel, "failure_reason": p.failure_reason,
            "order_number": number, "user_id": p.user_id, "phone": phone, "created_at": dt(p.created_at), "verified_at": dt(p.verified_at)}


@router.get("/payments", summary="فهرست جست‌وجوپذیر پرداخت‌ها")
async def list_payments(auth: Auth = Depends(require_perm("finance.view")), db: AsyncSession = Depends(get_db),
                        status: str | None = Query(default=None, pattern="^(initiated|pending|succeeded|failed|expired)$"),
                        gateway: str | None = Query(default=None, pattern="^(zarinpal|wallet)$"),
                        purpose: str | None = Query(default=None, pattern="^(order|wallet_topup)$"),
                        q: str | None = Query(default=None, max_length=64), date_from: date | None = None, date_to: date | None = None,
                        page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    stmt = select(Payment, Order.number, User.phone).outerjoin(Order, Order.id == Payment.order_id).join(User, User.id == Payment.user_id)
    if status:
        stmt = stmt.where(Payment.status == status)
    if gateway:
        stmt = stmt.where(Payment.gateway == gateway)
    if purpose:
        stmt = stmt.where(Payment.purpose == purpose)
    if q and q.strip():
        t = q.strip()
        stmt = stmt.where(or_(Order.number.ilike(f"%{t}%"), Payment.ref_id == t, Payment.authority == t, User.phone.ilike(f"%{t}%"),
                              cast(Payment.public_id, String).ilike(f"{t}%")))
    if date_from:
        stmt = stmt.where(Payment.created_at >= datetime.combine(date_from, datetime.min.time(), tzinfo=local_now().tzinfo))
    if date_to:
        stmt = stmt.where(Payment.created_at < datetime.combine(date_to + timedelta(days=1), datetime.min.time(), tzinfo=local_now().tzinfo))
    sub = stmt.subquery()
    total = (await db.execute(select(func.count()).select_from(sub))).scalar_one()
    summary = (await db.execute(select(func.count(), func.coalesce(func.sum(sub.c.amount), 0)).select_from(sub).where(sub.c.status == "succeeded"))).one()
    rows = (await db.execute(stmt.order_by(Payment.id.desc()).offset((page - 1) * page_size).limit(page_size))).all()
    return ok([_payment_row(p, n, ph) for p, n, ph in rows],
              {**page_meta(page, page_size, total), "succeeded_count": summary[0], "succeeded_amount": money(summary[1])})


@router.get("/payments/{public_id}")
async def payment_detail(public_id: str, auth: Auth = Depends(require_perm("finance.view")), db: AsyncSession = Depends(get_db)):
    if not re.fullmatch(r"[0-9a-fA-F-]{36}", public_id):
        raise NotFound("پرداخت یافت نشد.")
    row = (await db.execute(select(Payment, Order.number, User.phone).outerjoin(Order, Order.id == Payment.order_id)
                            .join(User, User.id == Payment.user_id).where(Payment.public_id == public_id))).first()
    if not row:
        raise NotFound("پرداخت یافت نشد.")
    p, number, phone = row
    events = (await db.execute(select(PaymentEvent).where(PaymentEvent.payment_id == p.id).order_by(PaymentEvent.id))).scalars().all()
    return ok({**_payment_row(p, number, phone), "expires_at": dt(p.expires_at),
               "events": [{"type": e.type, "data": e.data, "created_at": dt(e.created_at)} for e in events]})


# ================================================================== inventory (products.manage)
LOW_STOCK = 5


@router.get("/inventory", summary="گزارش موجودی: کم، ناموجود، بدون محدودیت")
async def inventory(auth: Auth = Depends(PRODUCTS), db: AsyncSession = Depends(get_db),
                    filter: str = Query(default="attention", pattern="^(attention|low|out|tracked|unlimited|all)$"),
                    q: str | None = Query(default=None, max_length=80), page: int = Query(1, ge=1), page_size: int = Query(30, ge=1, le=100)):
    from app.models import ProviderProduct
    stmt = select(Product).outerjoin(ProviderProduct, ProviderProduct.id == Product.provider_product_id).where(Product.deleted_at.is_(None))
    var_low = select(ProductVariant.product_id).where(ProductVariant.is_active.is_(True), ProductVariant.stock.is_not(None),
                                                      ProductVariant.stock <= LOW_STOCK)
    out_cond = or_(Product.stock == 0, ProviderProduct.in_stock.is_(False))
    low_cond = or_(Product.stock.between(1, LOW_STOCK), Product.id.in_(var_low))
    if filter == "out":
        stmt = stmt.where(out_cond)
    elif filter == "low":
        stmt = stmt.where(low_cond)
    elif filter == "attention":
        stmt = stmt.where(or_(out_cond, low_cond))
    elif filter == "tracked":
        stmt = stmt.where(Product.stock.is_not(None))
    elif filter == "unlimited":
        stmt = stmt.where(Product.stock.is_(None), Product.fulfillment_type == "manual")
    if q and q.strip():
        stmt = stmt.where(or_(Product.title.ilike(f"%{q.strip()}%"), Product.slug.ilike(f"%{q.strip()}%")))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(Product.stock.asc().nulls_last(), Product.sales_count.desc())
                             .offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    alerts = dict((await db.execute(select(StockAlert.product_id, func.count()).where(StockAlert.notified_at.is_(None),
                                                                                         StockAlert.product_id.in_([p.id for p in rows]))
                                    .group_by(StockAlert.product_id))).all()) if rows else {}
    out_n = (await db.execute(select(func.count()).select_from(Product).outerjoin(ProviderProduct, ProviderProduct.id == Product.provider_product_id)
                              .where(Product.deleted_at.is_(None), out_cond))).scalar_one()
    low_n = (await db.execute(select(func.count()).select_from(Product).where(Product.deleted_at.is_(None), low_cond))).scalar_one()
    data = []
    for p in rows:
        pp = p.provider_product
        data.append({"id": p.id, "slug": p.slug, "title": p.title, "image_url": p.image_url, "status": p.status, "is_visible": p.is_visible,
                     "fulfillment_type": p.fulfillment_type, "stock": p.stock, "sales_count": p.sales_count,
                     "provider_in_stock": pp.in_stock if pp else None, "provider_stock": pp.stock if pp else None,
                     "provider_synced_at": dt(pp.synced_at) if pp else None, "waiting_alerts": alerts.get(p.id, 0),
                     "variants": [{"id": v.id, "title": v.title, "stock": v.stock, "is_active": v.is_active} for v in p.variants]})
    return ok(data, {**page_meta(page, page_size, total), "out_count": out_n, "low_count": low_n, "low_threshold": LOW_STOCK})


class VariantStockIn(BaseModel):
    id: int
    stock: int | None = Field(default=None, ge=0, le=1_000_000)


class StockIn(BaseModel):
    stock: int | None = Field(default=None, ge=0, le=1_000_000)
    variants: list[VariantStockIn] = Field(default_factory=list, max_length=100)


@router.put("/inventory/{pid}", summary="ویرایش سریع موجودی (خالی = بدون محدودیت)")
async def set_stock(pid: int, body: StockIn, request: Request, auth: Auth = Depends(PRODUCTS), db: AsyncSession = Depends(get_db)):
    p = (await db.execute(select(Product).where(Product.id == pid, Product.deleted_at.is_(None)).with_for_update(of=Product))).unique().scalar_one_or_none()
    if not p:
        raise NotFound("محصول یافت نشد.")
    before = {"stock": p.stock, "variants": {v.id: v.stock for v in p.variants}}
    p.stock = body.stock
    vmap = {v.id: v for v in p.variants}
    for vs in body.variants:
        if vs.id not in vmap:
            raise ValidationFailed("تنوع نامعتبر است.")
        vmap[vs.id].stock = vs.stock
    await log(db, request, auth, "inventory.update", "product", pid, before, {"stock": p.stock, "variants": {v.id: v.stock for v in body.variants}})
    await db.commit()
    return ok({"id": p.id, "stock": p.stock})


# ================================================================== navigation (content.manage)
@router.get("/navigation")
async def get_navigation(auth: Auth = Depends(require_perm("content.manage")), db: AsyncSession = Depends(get_db)):
    return ok(await get_setting(db, "navigation"))


class NavigationIn(BaseModel):
    value: dict


@router.put("/navigation", summary="ذخیرهٔ منوی سربرگ و فوتر")
async def put_navigation(body: NavigationIn, request: Request, auth: Auth = Depends(require_perm("content.manage")),
                         db: AsyncSession = Depends(get_db)):
    from pydantic import ValidationError

    from app.core.errors import fa_validation_message
    try:
        value = settings_schemas.normalize("navigation", body.value)
    except ValidationError as exc:
        details = [{"field": ".".join(str(x) for x in e["loc"]), "message": fa_validation_message(e)} for e in exc.errors()[:10]]
        raise ValidationFailed("مقادیر منو نامعتبر است.", details=details) from exc
    before = await get_setting(db, "navigation")
    await set_setting(db, "navigation", value, auth.user.id)
    await log(db, request, auth, "settings.update", "setting", "navigation", before, value)
    await db.commit()
    return ok(value)


# ================================================================== broadcasts (notifications.send)
class BroadcastIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    body: str = Field(min_length=5, max_length=2000)
    link: str | None = Field(default=None, max_length=300)
    audience: str = Field(pattern="^(all|buyers|non_buyers|inactive|users)$")
    days: int | None = Field(default=None, ge=1, le=3650)
    phones: list[str] = Field(default_factory=list, max_length=5000)
    channels: list[str] = Field(min_length=1, max_length=4)

    @field_validator("link")
    @classmethod
    def _u(cls, v):
        return blog.safe_url(v)

    @field_validator("channels")
    @classmethod
    def _ch(cls, v):
        bad = [c for c in v if c not in ("inapp", "telegram", "bale", "sms")]
        if bad:
            raise ValueError("کانال نامعتبر است.")
        return list(dict.fromkeys(v))


SEND = require_perm("notifications.send")


async def _audience(db, body: BroadcastIn) -> dict:
    params: dict = {}
    if body.audience == "inactive":
        params["days"] = body.days or 30
    if body.audience == "users":
        from app.services.auth import normalize_phone
        phones = []
        for raw in body.phones:
            try:
                phones.append(normalize_phone(raw))
            except Exception:  # noqa: BLE001
                raise ValidationFailed(f"شمارهٔ «{raw[:20]}» معتبر نیست.", code="invalid_phone") from None
        ids = (await db.execute(select(User.id).where(User.phone.in_(phones)))).scalars().all()
        if not ids:
            raise ValidationFailed("هیچ کاربری با این شماره‌ها پیدا نشد.", code="no_users")
        params["user_ids"] = list(ids)
    return params


def _sms_allowed() -> bool:
    return sms.notifications_available() and "broadcast" in sms.notify_events()


@router.get("/broadcasts")
async def list_broadcasts(auth: Auth = Depends(SEND), db: AsyncSession = Depends(get_db), page: int = Query(1, ge=1)):
    total = (await db.execute(select(func.count()).select_from(Broadcast))).scalar_one()
    rows = (await db.execute(select(Broadcast).order_by(Broadcast.id.desc()).offset((page - 1) * 20).limit(20))).scalars().all()
    return ok([M.broadcast_out(b) for b in rows], {**page_meta(page, 20, total), "sms_available": _sms_allowed(),
                                                  "audiences": M.AUDIENCES})


@router.post("/broadcasts/preview", summary="تعداد مخاطبان پیش از ارسال")
async def preview_broadcast(body: BroadcastIn, auth: Auth = Depends(SEND), db: AsyncSession = Depends(get_db)):
    params = await _audience(db, body)
    return ok({"recipients": await M.audience_count(db, body.audience, params)})


@router.post("/broadcasts", summary="ارسال اعلان همگانی (در صف پس‌زمینه)")
async def create_broadcast(body: BroadcastIn, request: Request, auth: Auth = Depends(SEND), db: AsyncSession = Depends(get_db)):
    from app.core.ratelimit import hit
    await hit(f"broadcast:{auth.user.id}", 5, 3600, strict=True)
    if "sms" in body.channels and not _sms_allowed():
        raise ValidationFailed("ارسال پیامک همگانی فعال نیست (هزینه دارد و باید در تنظیمات سرور مجاز شود).", code="sms_not_allowed")
    params = await _audience(db, body)
    total = await M.audience_count(db, body.audience, params)
    if total == 0:
        raise ValidationFailed("این گروه مخاطبی ندارد.", code="no_recipients")
    b = Broadcast(title=body.title, body=body.body, link=body.link, audience=body.audience, audience_params=params,
                  channels=body.channels, total=total, created_by=auth.user.id)
    db.add(b)
    await db.flush()
    await jobs.enqueue(db, "broadcast", {"broadcast_id": b.id}, unique_key=f"broadcast:{b.id}:0")
    await log(db, request, auth, "broadcast.create", "broadcast", b.id, None,
              {"title": b.title, "audience": b.audience, "channels": b.channels, "total": total})
    await db.commit()
    await db.refresh(b)
    return ok(M.broadcast_out(b))


@router.post("/broadcasts/{bid}/cancel")
async def cancel_broadcast(bid: int, request: Request, auth: Auth = Depends(SEND), db: AsyncSession = Depends(get_db)):
    b = (await db.execute(select(Broadcast).where(Broadcast.id == bid).with_for_update())).scalar_one_or_none()
    if not b:
        raise NotFound("اعلان یافت نشد.")
    if b.status in ("queued", "running"):
        b.status, b.finished_at = "cancelled", utcnow()
        await log(db, request, auth, "broadcast.cancel", "broadcast", bid, None, {"sent": b.sent})
        await db.commit()
    return ok(M.broadcast_out(b))


# ================================================================== behavior analytics (users.view)
@router.get("/analytics/behavior", summary="گزارش رفتار کاربران (تجمیعی)")
async def behavior(auth: Auth = Depends(require_perm("users.view")), db: AsyncSession = Depends(get_db),
                   days: int = Query(30, ge=7, le=180)):
    tz = local_now().tzinfo
    start_day = local_now().date() - timedelta(days=days - 1)
    start = datetime.combine(start_day, datetime.min.time(), tzinfo=tz)
    day_col = lambda col: func.date(func.timezone("Asia/Tehran", col))  # noqa: E731

    async def series(stmt):
        return {str(d): int(n) for d, n in (await db.execute(stmt)).all()}

    def per_day(col, value, *where):
        d = day_col(col)
        return select(d, value).where(*where).group_by(d)

    signups = await series(per_day(User.created_at, func.count(), User.created_at >= start, User.is_staff.is_(False)))
    logins = await series(per_day(UserActivity.created_at, func.count(func.distinct(UserActivity.user_id)),
                                  UserActivity.created_at >= start, UserActivity.action.like("login:%")))
    orders_created = await series(per_day(Order.created_at, func.count(), Order.created_at >= start))
    orders_paid = await series(per_day(Order.paid_at, func.count(), Order.paid_at >= start))
    metric_rows = (await db.execute(select(AnalyticsDaily.metric, AnalyticsDaily.day, func.sum(AnalyticsDaily.count))
                                    .where(AnalyticsDaily.day >= start_day).group_by(AnalyticsDaily.metric, AnalyticsDaily.day))).all()
    metric_series: dict[str, dict[str, int]] = {}
    for m, d, n in metric_rows:
        metric_series.setdefault(m, {})[str(d)] = int(n)
    daily = []
    for i in range(days):
        d = str(start_day + timedelta(days=i))
        daily.append({"day": d, "signups": signups.get(d, 0), "active_users": logins.get(d, 0),
                      "product_views": metric_series.get("product_view", {}).get(d, 0), "searches": metric_series.get("search", {}).get(d, 0),
                      "cart_adds": metric_series.get("cart_add", {}).get(d, 0), "orders": orders_created.get(d, 0), "paid": orders_paid.get(d, 0)})

    async def top(metric: str, limit: int = 10):
        return (await db.execute(select(AnalyticsDaily.key, func.sum(AnalyticsDaily.count).label("n")).where(
            AnalyticsDaily.day >= start_day, AnalyticsDaily.metric == metric).group_by(AnalyticsDaily.key)
            .order_by(func.sum(AnalyticsDaily.count).desc()).limit(limit))).all()

    async def with_titles(rows):
        ids = [int(k) for k, _ in rows if k.isdigit()]
        titles = dict((await db.execute(select(Product.id, Product.title).where(Product.id.in_(ids)))).all()) if ids else {}
        slugs = dict((await db.execute(select(Product.id, Product.slug).where(Product.id.in_(ids)))).all()) if ids else {}
        return [{"id": int(k), "title": titles.get(int(k), f"#{k}"), "slug": slugs.get(int(k)), "count": int(n)} for k, n in rows if k.isdigit()]

    viewed = await with_titles(await top("product_view"))
    carted = await with_titles(await top("cart_add"))
    searches = [{"q": k, "count": int(n)} for k, n in await top("search", 15)]
    zero = [{"q": k, "count": int(n)} for k, n in await top("search_zero", 15)]
    totals = {k: sum(v.values()) for k, v in metric_series.items()}
    created_total = sum(orders_created.values())
    paid_total = sum(orders_paid.values())
    abandoned = (await db.execute(select(func.count(func.distinct(Cart.id))).join(CartItem, CartItem.cart_id == Cart.id)
                                  .where(Cart.updated_at < utcnow() - timedelta(hours=24)))).scalar_one()
    active_window = (await db.execute(select(func.count(func.distinct(UserActivity.user_id))).where(
        UserActivity.created_at >= start, UserActivity.action.like("login:%")))).scalar_one()
    repeat = (await db.execute(select(func.count()).select_from(
        select(Order.user_id).where(Order.paid_at.is_not(None)).group_by(Order.user_id).having(func.count() > 1).subquery()))).scalar_one()
    buyers = (await db.execute(select(func.count(func.distinct(Order.user_id))).where(Order.paid_at.is_not(None)))).scalar_one()
    channels = dict((await db.execute(select(Order.channel, func.count()).where(Order.created_at >= start).group_by(Order.channel))).all())
    return ok({
        "days": days, "daily": daily,
        "funnel": {"product_views": totals.get("product_view", 0), "cart_adds": totals.get("cart_add", 0),
                   "orders": created_total, "paid": paid_total},
        "kpis": {"signups": sum(signups.values()), "active_users": active_window, "abandoned_carts": abandoned,
                 "buyers": buyers, "repeat_buyers": repeat, "searches": totals.get("search", 0), "zero_searches": totals.get("search_zero", 0),
                 "blog_views": totals.get("blog_view", 0)},
        "channels": channels, "top_viewed": viewed, "top_carted": carted, "top_searches": searches, "zero_result_searches": zero,
    })


# ================================================================== files (content.manage or products.manage)
FILES = require_any_perm("content.manage", "products.manage")
FOLDERS = {"media": "رسانهٔ عمومی", "products": "تصاویر محصولات", "blog": "تصاویر مجله"}
_NAME = re.compile(r"^[a-f0-9]{32}\.(png|jpg|gif|webp|pdf)$")


async def _referenced(db, url: str) -> bool:
    like = f"%{url}%"
    checks = [
        select(Product.id).where(or_(Product.image_url == url, Product.description.like(like))).limit(1),
        select(ProductImage.id).where(ProductImage.url == url).limit(1),
        select(BlogPost.id).where(or_(BlogPost.cover_url == url, BlogPost.body.like(like))).limit(1),
        select(Brand.id).where(Brand.logo_url == url).limit(1),
        select(Campaign.id).where(or_(Campaign.banner_url == url, Campaign.description.like(like))).limit(1),
        select(SystemSetting.key).where(cast(SystemSetting.value, String).like(like)).limit(1),
    ]
    from app.models import BlogAuthor
    checks.append(select(BlogAuthor.id).where(BlogAuthor.avatar_url == url).limit(1))
    for stmt in checks:
        if (await db.execute(stmt)).first():
            return True
    return False


@router.get("/files", summary="فایل‌ها و تصاویر عمومی")
async def list_files(auth: Auth = Depends(FILES), db: AsyncSession = Depends(get_db),
                     folder: str = Query(default="media", pattern="^(media|products|blog)$"),
                     page: int = Query(1, ge=1), page_size: int = Query(40, ge=1, le=100)):
    base = os.path.join(settings.UPLOAD_DIR, folder)
    entries = []
    seen: set[str] = set()
    if os.path.isdir(base):
        for e in os.scandir(base):
            if e.is_file() and _NAME.match(e.name):
                st = e.stat()
                entries.append((st.st_mtime, e.name, st.st_size))
                seen.add(e.name)
    # the disk is ephemeral on the current host: list the durable copies too
    for created, name, size in await file_store.listing(db, folder):
        if name not in seen and _NAME.match(name):
            entries.append((created.timestamp(), name, size))
    entries.sort(reverse=True)
    chunk = entries[(page - 1) * page_size: page * page_size]
    out = []
    for mtime, name, size in chunk:
        url = f"/uploads/{folder}/{name}"
        out.append({"name": name, "url": url, "size": size, "folder": folder,
                    "modified_at": datetime.fromtimestamp(mtime, tz=local_now().tzinfo).isoformat(),
                    "is_image": not name.endswith(".pdf"), "in_use": await _referenced(db, url)})
    used = sum(s for _, _, s in entries)
    return ok(out, {**page_meta(page, page_size, len(entries)), "folders": FOLDERS, "total_bytes": used})


@router.post("/files", summary="بارگذاری در رسانهٔ عمومی")
async def upload_file(request: Request, file: UploadFile = File(...), auth: Auth = Depends(FILES), db: AsyncSession = Depends(get_db)):
    info = await save_upload(file, "media", images_only=True, db=db)
    url = f"/uploads/{info['path']}"
    await log(db, request, auth, "file.upload", "file", info["path"], None, {"size": info["size"], "name": info["name"]})
    await db.commit()
    return ok({"url": url, "size": info["size"], "name": info["path"].split("/")[-1]})


@router.delete("/files/{folder}/{name}", summary="انتقال فایل استفاده‌نشده به سطل بازیافت")
async def delete_file(folder: str, name: str, request: Request, auth: Auth = Depends(FILES), db: AsyncSession = Depends(get_db)):
    if folder not in FOLDERS or not _NAME.match(name):
        raise NotFound("فایل یافت نشد.")
    src = os.path.join(settings.UPLOAD_DIR, folder, name)
    if not os.path.isfile(src):
        raise NotFound("فایل یافت نشد.")
    url = f"/uploads/{folder}/{name}"
    if await _referenced(db, url):
        raise Conflict("این فایل در محصول، مقاله، بنر یا تنظیمات استفاده شده است؛ ابتدا آن را از آن‌جا بردارید.", code="file_in_use")
    trash = os.path.join(settings.UPLOAD_DIR, ".trash", folder)
    os.makedirs(trash, exist_ok=True)
    shutil.move(src, os.path.join(trash, name))  # recoverable; never hard-deleted from the console
    await file_store.forget(db, folder, name)  # the durable copy goes with it
    await log(db, request, auth, "file.delete", "file", f"{folder}/{name}", {"url": url}, None)
    await db.commit()
    return ok({"deleted": True})
