from __future__ import annotations

from decimal import Decimal

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from pydantic import AliasChoices, BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, require_perm
from app.api.responses import ok, page_meta
from app.api.v1.admin.common import log
from app.core.database import get_db
from app.core.errors import Conflict, NotFound
from app.models import Category, Product, ProductImage, ProductVariant, Provider, ProviderProduct
from app.providers.registry import get_provider
from app.schemas import serializers as S
from app.services import pricing
from app.core.crypto import random_code
from app.services.common import slugify, utcnow
from app.services.uploads import save_upload

router = APIRouter()
PERM = require_perm("products.manage")


class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    slug: str | None = Field(default=None, max_length=140)
    description: str | None = None
    icon: str | None = Field(default=None, max_length=64)
    parent_id: int | None = None
    sort_order: int = 0
    is_active: bool = True


class SpecIn(BaseModel):
    # Stored/served as {"label", "value"} (storefront + bots); "key" accepted for older clients.
    label: str = Field(max_length=80, validation_alias=AliasChoices("label", "key"))
    value: str = Field(max_length=300)


class FieldIn(BaseModel):
    key: str = Field(pattern=r"^[a-z0-9_]{1,32}$")
    label: str = Field(max_length=80)
    required: bool = True
    type: str = Field(default="text", pattern="^(text|email|url|tel|number)$")
    placeholder: str | None = Field(default=None, max_length=120)


class VariantIn(BaseModel):
    id: int | None = None
    title: str = Field(max_length=120)
    sku: str | None = None
    provider_external_id: str | None = None
    cost_price: Decimal | None = Field(default=None, ge=0)
    fixed_price: Decimal | None = Field(default=None, gt=0)
    stock: int | None = Field(default=None, ge=0)
    is_active: bool = True


class ProductIn(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    slug: str | None = Field(default=None, max_length=160)
    category_id: int | None = None
    brand_id: int | None = None
    short_description: str | None = Field(default=None, max_length=300)
    description: str | None = None
    image_url: str | None = Field(default=None, max_length=500)
    status: str = Field(default="active", pattern="^(active|inactive)$")
    is_visible: bool = True
    is_featured: bool = False
    fulfillment_type: str = Field(default="manual", pattern="^(manual|provider)$")
    provider_product_id: int | None = None
    cost_price: Decimal | None = Field(default=None, ge=0)
    cost_currency: str = Field(default="USD", pattern="^[A-Z]{3,5}$")
    profit_percent: Decimal | None = Field(default=None, ge=0, le=1000)
    extra_fee: Decimal = Field(default=Decimal(0), ge=0)
    fixed_price: Decimal | None = Field(default=None, gt=0)
    compare_at_price: Decimal | None = Field(default=None, gt=0)
    discount_percent: Decimal | None = Field(default=None, ge=0, lt=100)
    stock: int | None = Field(default=None, ge=0)
    allow_quantity: bool = True
    max_per_order: int = Field(default=10, ge=1, le=1000)
    delivery_time: str | None = Field(default=None, max_length=80)
    specs: list[SpecIn] = []
    required_fields: list[FieldIn] = []
    variants: list[VariantIn] = []


def _admin_product(p: Product, q) -> dict:
    d = S.product_card(p, q)
    d.update({"status": p.status, "is_visible": p.is_visible, "fulfillment_type": p.fulfillment_type,
              "provider_product_id": p.provider_product_id, "provider_external_id": p.provider_product.external_id if p.provider_product else None,
              "cost_price": str(p.cost_price) if p.cost_price is not None else None, "cost_currency": p.cost_currency,
              "unit_cost_toman": S.money(q.unit_cost_toman), "profit_percent": str(p.profit_percent) if p.profit_percent is not None else None,
              "extra_fee": S.money(p.extra_fee), "fixed_price": S.money(p.fixed_price), "compare_at_price_manual": S.money(p.compare_at_price),
              "discount_percent_manual": str(p.discount_percent) if p.discount_percent is not None else None, "stock": p.stock,
              "allow_quantity": p.allow_quantity, "max_per_order": p.max_per_order, "description": p.description,
              "specs": p.specs or [], "required_fields": p.required_fields or [], "sales_count": p.sales_count,
              "category_id": p.category_id, "brand_id": p.brand_id, "price_error": q.reason, "deleted": p.deleted_at is not None,
              "images": [{"id": i.id, "url": i.url, "alt": i.alt} for i in p.images],
              "variants": [{"id": v.id, "title": v.title, "sku": v.sku, "provider_external_id": v.provider_external_id,
                            "cost_price": str(v.cost_price) if v.cost_price is not None else None, "fixed_price": S.money(v.fixed_price),
                            "stock": v.stock, "is_active": v.is_active} for v in p.variants],
              "created_at": S.dt(p.created_at), "updated_at": S.dt(p.updated_at)})
    return d


_SNAPSHOT_FIELDS = ("title", "slug", "status", "is_visible", "is_featured", "category_id", "brand_id", "cost_price", "cost_currency",
                   "profit_percent", "extra_fee", "fixed_price", "discount_percent", "compare_at_price", "stock",
                   "max_per_order", "fulfillment_type", "provider_id", "provider_product_id", "specs", "required_fields")


def _snapshot(p: Product) -> dict:
    """JSON-safe before/after image for the audit log (native bools/ints, plain decimal strings)."""
    out: dict = {}
    for k in _SNAPSHOT_FIELDS:
        v = getattr(p, k, None)
        if isinstance(v, Decimal):
            v = format(v.normalize(), "f")
        elif v is not None and not isinstance(v, (bool, int, str, list, dict)):
            v = str(v)
        out[k] = v
    return out


# ------------------------------------------------------------------ categories
@router.get("/categories")
async def list_categories(auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Category).where(Category.deleted_at.is_(None)).order_by(Category.sort_order, Category.id))).scalars().all()
    return ok([{**S.category(c), "is_active": c.is_active} for c in rows])


@router.post("/categories")
async def create_category(body: CategoryIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    c = Category(**body.model_dump(exclude={"slug"}), slug=slugify(body.slug or body.name))
    db.add(c)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise Conflict("نامک (slug) تکراری است.") from exc
    await log(db, request, auth, "category.create", "category", c.id, None, body.model_dump())
    await db.commit()
    return ok(S.category(c))


@router.put("/categories/{cid}")
async def update_category(cid: int, body: CategoryIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    c = await db.get(Category, cid)
    if not c or c.deleted_at:
        raise NotFound("دسته‌بندی یافت نشد.")
    if body.parent_id == cid:
        raise Conflict("دسته نمی‌تواند والد خودش باشد.")
    for k, v in body.model_dump(exclude={"slug"}).items():
        setattr(c, k, v)
    if body.slug:
        c.slug = slugify(body.slug)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise Conflict("نامک (slug) تکراری است.") from exc
    await log(db, request, auth, "category.update", "category", cid, None, body.model_dump())
    await db.commit()
    return ok(S.category(c))


@router.delete("/categories/{cid}", summary="حذف نرم دسته‌بندی")
async def delete_category(cid: int, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    c = await db.get(Category, cid)
    if not c:
        raise NotFound("دسته‌بندی یافت نشد.")
    c.deleted_at, c.is_active = utcnow(), False
    await log(db, request, auth, "category.delete", "category", cid)
    await db.commit()
    return ok()


# ------------------------------------------------------------------ products
@router.get("/products")
async def list_products(auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db), q: str | None = None,
                        status: str | None = None, category_id: int | None = None, include_deleted: bool = False,
                        page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    stmt = select(Product)
    if not include_deleted:
        stmt = stmt.where(Product.deleted_at.is_(None))
    if q:
        stmt = stmt.where(or_(Product.title.ilike(f"%{q}%"), Product.slug.ilike(f"%{q}%")))
    if status:
        stmt = stmt.where(Product.status == status)
    if category_id:
        stmt = stmt.where(Product.category_id == category_id)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(Product.id.desc()).offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    rates, cfg = await pricing.pricing_context(db)
    return ok([_admin_product(p, pricing.safe_quote(p, None, rates, cfg)) for p in rows], page_meta(page, page_size, total))


class PricePreviewIn(BaseModel):
    cost_price: Decimal | None = Field(default=None, ge=0)
    cost_currency: str = Field(default="USD", pattern="^[A-Z]{3,5}$")
    profit_percent: Decimal | None = Field(default=None, ge=0, le=1000)
    extra_fee: Decimal = Field(default=Decimal(0), ge=0)
    fixed_price: Decimal | None = Field(default=None, gt=0)
    compare_at_price: Decimal | None = Field(default=None, gt=0)
    discount_percent: Decimal | None = Field(default=None, ge=0, lt=100)
    variants: list[VariantIn] = []


@router.post("/products/price-preview", summary="پیش‌نمایش قیمت فروش (محاسبه سمت سرور، بدون ذخیره)")
async def price_preview(body: PricePreviewIn, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    rates, cfg = await pricing.pricing_context(db)
    p = Product(**body.model_dump(exclude={"variants"}), variants=[], images=[])  # transient: never added to the session

    def view(q):
        return {"price": S.money(q.unit_price) if q.available else None, "compare_at_price": S.money(q.compare_at),
                "discount_percent": q.discount_percent, "unit_cost_toman": S.money(q.unit_cost_toman),
                "exchange_rate": str(q.exchange_rate) if q.exchange_rate is not None else None, "error": q.reason}
    out = view(pricing.safe_quote(p, None, rates, cfg))
    out["variants"] = [view(pricing.safe_quote(p, ProductVariant(**v.model_dump(exclude={"id"})), rates, cfg)) for v in body.variants]
    out["rates"] = {k: str(v) for k, v in rates.items()}
    out["config"] = cfg
    return ok(out)


@router.get("/products/{pid}")
async def get_product(pid: int, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = await db.get(Product, pid)
    if not p:
        raise NotFound("محصول یافت نشد.")
    rates, cfg = await pricing.pricing_context(db)
    return ok(_admin_product(p, pricing.safe_quote(p, None, rates, cfg)))


async def _apply(db: AsyncSession, p: Product, body: ProductIn) -> None:
    data = body.model_dump(exclude={"slug", "specs", "required_fields", "variants"})
    for k, v in data.items():
        setattr(p, k, v)
    if body.slug:
        p.slug = slugify(body.slug)
    elif not p.slug:
        base = slugify(body.title)
        taken = (await db.execute(select(Product.id).where(Product.slug == base))).first()
        p.slug = base if not taken else f"{base}-{random_code(5, '23456789abcdefghjkmnpqrstuvwxyz')}"
    p.specs = [s.model_dump() for s in body.specs] or None
    p.required_fields = [f.model_dump() for f in body.required_fields] or None
    if body.fulfillment_type == "provider":
        if not body.provider_product_id:
            raise Conflict("برای محصول تأمین‌کننده، انتخاب محصول تأمین‌کننده الزامی است.")
        pp = await db.get(ProviderProduct, body.provider_product_id)
        if not pp:
            raise NotFound("محصول تأمین‌کننده یافت نشد.")
        p.provider_id = pp.provider_id
    else:
        p.provider_id, p.provider_product_id = None, None
    if body.category_id and not await db.get(Category, body.category_id):
        raise NotFound("دسته‌بندی یافت نشد.")
    if body.brand_id:
        from app.models import Brand
        b = await db.get(Brand, body.brand_id)
        if not b or b.deleted_at is not None:
            raise NotFound("برند یافت نشد.")
    existing = {v.id: v for v in p.variants} if p.id else {}
    keep = set()
    for vin in body.variants:
        if vin.id and vin.id in existing:
            v = existing[vin.id]
            for k, val in vin.model_dump(exclude={"id"}).items():
                setattr(v, k, val)
            keep.add(v.id)
        else:
            p.variants.append(ProductVariant(**vin.model_dump(exclude={"id"})))
    for vid, v in existing.items():
        if vid not in keep:
            v.is_active = False  # never hard-delete: past orders reference variants


@router.post("/products")
async def create_product(body: ProductIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = Product(variants=[], images=[])
    await _apply(db, p, body)
    db.add(p)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise Conflict("نامک (slug) محصول تکراری است.") from exc
    await log(db, request, auth, "product.create", "product", p.id, None, _snapshot(p))
    await db.commit()
    await db.refresh(p)
    rates, cfg = await pricing.pricing_context(db)
    return ok(_admin_product(p, pricing.safe_quote(p, None, rates, cfg)))


@router.put("/products/{pid}")
async def update_product(pid: int, body: ProductIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = await db.get(Product, pid)
    if not p or p.deleted_at:
        raise NotFound("محصول یافت نشد.")
    before = _snapshot(p)
    await _apply(db, p, body)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise Conflict("نامک (slug) محصول تکراری است.") from exc
    await log(db, request, auth, "product.update", "product", pid, before, _snapshot(p))
    await db.commit()
    await db.refresh(p)
    rates, cfg = await pricing.pricing_context(db)
    return ok(_admin_product(p, pricing.safe_quote(p, None, rates, cfg)))


class ToggleIn(BaseModel):
    status: str | None = Field(default=None, pattern="^(active|inactive)$")
    is_visible: bool | None = None
    is_featured: bool | None = None


@router.patch("/products/{pid}", summary="فعال/غیرفعال، نمایش، ویژه")
async def toggle_product(pid: int, body: ToggleIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = await db.get(Product, pid)
    if not p or p.deleted_at:
        raise NotFound("محصول یافت نشد.")
    before = _snapshot(p)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(p, k, v)
    await log(db, request, auth, "product.toggle", "product", pid, before, body.model_dump(exclude_none=True))
    await db.commit()
    return ok()


@router.delete("/products/{pid}", summary="حذف نرم محصول")
async def delete_product(pid: int, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = await db.get(Product, pid)
    if not p:
        raise NotFound("محصول یافت نشد.")
    p.deleted_at, p.status, p.is_visible = utcnow(), "inactive", False
    await log(db, request, auth, "product.delete", "product", pid)
    await db.commit()
    return ok()


@router.post("/products/{pid}/images", summary="آپلود تصویر محصول")
async def upload_image(pid: int, request: Request, file: UploadFile = File(...), make_primary: bool = False,
                       auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = await db.get(Product, pid)
    if not p:
        raise NotFound("محصول یافت نشد.")
    info = await save_upload(file, "products", images_only=True, db=db)
    url = f"/uploads/{info['path']}"
    db.add(ProductImage(product_id=p.id, url=url, alt=p.title, sort_order=len(p.images)))
    if make_primary or not p.image_url:
        p.image_url = url
    await log(db, request, auth, "product.image_upload", "product", pid, None, {"url": url})
    await db.commit()
    return ok({"url": url})


@router.delete("/products/{pid}/images/{image_id}")
async def delete_image(pid: int, image_id: int, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    img = await db.get(ProductImage, image_id)
    if not img or img.product_id != pid:
        raise NotFound("تصویر یافت نشد.")
    await db.delete(img)
    await log(db, request, auth, "product.image_delete", "product", pid, {"url": img.url})
    await db.commit()
    return ok()


# ------------------------------------------------------------------ providers
@router.get("/providers")
async def providers(auth: Auth = Depends(require_perm("providers.manage")), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Provider))).scalars().all()
    out = []
    for r in rows:
        impl = get_provider(r.code)
        out.append({"id": r.id, "code": r.code, "name": r.name, "is_active": r.is_active, "configured": bool(impl and impl.enabled),
                    "last_check_at": S.dt(r.last_check_at), "last_check_ok": r.last_check_ok, "last_error": r.last_error,
                    "balance": str(r.balance) if r.balance is not None else None, "balance_currency": r.balance_currency,
                    "account": (r.config or {}).get("account"),
                    "webhook_url": (r.config or {}).get("webhook_url") if (r.config or {}).get("webhook_secret_enc") else None})
    return ok(out)


@router.post("/providers/{code}/webhook", summary="ثبت یا چرخش وبهوک تأمین‌کننده")
async def register_provider_webhook(code: str, request: Request, auth: Auth = Depends(require_perm("providers.manage")),
                                    db: AsyncSession = Depends(get_db)):
    from app.services import provider_webhooks
    url = await provider_webhooks.register(db, code)
    await log(db, request, auth, "provider.webhook_register", "provider", code, None, {"url": url})
    await db.commit()
    return ok({"url": url})


@router.delete("/providers/{code}/webhook", summary="حذف وبهوک تأمین‌کننده")
async def remove_provider_webhook(code: str, request: Request, auth: Auth = Depends(require_perm("providers.manage")),
                                  db: AsyncSession = Depends(get_db)):
    from app.services import provider_webhooks
    removed = await provider_webhooks.remove(db, code)
    await log(db, request, auth, "provider.webhook_remove", "provider", code, None, {"removed": removed})
    await db.commit()
    return ok({"removed": removed})


@router.post("/providers/{code}/check", summary="بررسی اتصال و موجودی کیف پول تأمین‌کننده")
async def check_provider(code: str, auth: Auth = Depends(require_perm("providers.manage")), db: AsyncSession = Depends(get_db)):
    from app.services.provider_sync import check_provider as do_check
    row = await do_check(db, code)
    await db.commit()
    return ok({"ok": row.last_check_ok, "error": row.last_error, "balance": str(row.balance) if row.balance is not None else None})


@router.post("/providers/{code}/sync", summary="همگام‌سازی محصولات و نرخ ارز از تأمین‌کننده")
async def sync_provider(code: str, request: Request, auth: Auth = Depends(require_perm("providers.manage")), db: AsyncSession = Depends(get_db)):
    from app.services.provider_sync import sync_products
    count = await sync_products(db, code)
    await log(db, request, auth, "provider.sync", "provider", code, None, {"count": count})
    await db.commit()
    return ok({"synced": count})


@router.get("/providers/{code}/products")
async def provider_products(code: str, auth: Auth = Depends(require_perm("providers.manage")), db: AsyncSession = Depends(get_db),
                            q: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200)):
    prov = (await db.execute(select(Provider).where(Provider.code == code))).scalar_one_or_none()
    if not prov:
        raise NotFound("تأمین‌کننده یافت نشد.")
    stmt = select(ProviderProduct).where(ProviderProduct.provider_id == prov.id)
    if q:
        stmt = stmt.where(ProviderProduct.title.ilike(f"%{q}%"))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(ProviderProduct.title).offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return ok([{"id": r.id, "external_id": r.external_id, "title": r.title, "cost_price": str(r.cost_price) if r.cost_price is not None else None,
                "currency": r.currency, "in_stock": r.in_stock, "stock": r.stock, "synced_at": S.dt(r.synced_at)} for r in rows],
              page_meta(page, page_size, total))
