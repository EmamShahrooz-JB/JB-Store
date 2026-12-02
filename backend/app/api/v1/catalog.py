from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import ok, page_meta
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import NotFound
from app.models import Category, Product
from app.schemas import serializers as S
from app.services import pricing
from app.services.settings_service import DEFAULT_PAGES, get_setting

router = APIRouter(tags=["catalog"])


def _visible():
    return (Product.status == "active", Product.is_visible.is_(True), Product.deleted_at.is_(None))


async def _cards(db, products) -> list[dict]:
    rates, cfg = await pricing.pricing_context(db)
    return [S.product_card(p, pricing.safe_quote(p, None, rates, cfg)) for p in products]


@router.get("/categories", summary="فهرست دسته‌بندی‌ها")
async def categories(db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Category).where(Category.is_active.is_(True), Category.deleted_at.is_(None))
                             .order_by(Category.sort_order, Category.name))).scalars().all()
    counts = dict((await db.execute(select(Product.category_id, func.count()).where(*_visible()).group_by(Product.category_id))).all())
    return ok([{**S.category(c), "product_count": counts.get(c.id, 0)} for c in rows])


@router.get("/categories/{slug}")
async def category_detail(slug: str, db: AsyncSession = Depends(get_db)):
    c = (await db.execute(select(Category).where(Category.slug == slug, Category.is_active.is_(True), Category.deleted_at.is_(None)))).scalar_one_or_none()
    if not c:
        raise NotFound("دسته‌بندی یافت نشد.")
    return ok(S.category(c))


SORTS = {"newest": Product.created_at.desc(), "bestselling": Product.sales_count.desc(), "title": Product.title.asc(),
         "discount": Product.discount_percent.desc().nulls_last()}


@router.get("/products", summary="فهرست/جستجوی محصولات")
async def products(db: AsyncSession = Depends(get_db), q: str | None = Query(default=None, max_length=100),
                   category: str | None = None, featured: bool | None = None,
                   sort: str = Query(default="newest", pattern="^(newest|bestselling|title|discount|price_asc|price_desc)$"),
                   page: int = Query(default=1, ge=1, le=1000), page_size: int = Query(default=20, ge=1, le=60)):
    stmt = select(Product).where(*_visible())
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Product.title.ilike(like), Product.short_description.ilike(like), Product.description.ilike(like)))
    if category:
        cat = (await db.execute(select(Category).where(Category.slug == category))).scalar_one_or_none()
        if not cat:
            return ok([], page_meta(page, page_size, 0))
        child_ids = (await db.execute(select(Category.id).where(Category.parent_id == cat.id))).scalars().all()
        stmt = stmt.where(Product.category_id.in_([cat.id, *child_ids]))
    if featured is not None:
        stmt = stmt.where(Product.is_featured.is_(featured))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    if sort in ("price_asc", "price_desc"):
        # price is computed dynamically -> sort in memory over the filtered set (bounded)
        rows = (await db.execute(stmt.limit(1000))).unique().scalars().all()
        cards = await _cards(db, rows)
        sign = -1 if sort == "price_desc" else 1
        cards.sort(key=lambda c: (c["price"] is None, sign * int(c["price"] or 0)))
        return ok(cards[(page - 1) * page_size: page * page_size], page_meta(page, page_size, total))
    rows = (await db.execute(stmt.order_by(SORTS[sort], Product.id.desc()).offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    return ok(await _cards(db, rows), page_meta(page, page_size, total))


@router.get("/products/{slug}", summary="جزئیات محصول")
async def product_detail(slug: str, db: AsyncSession = Depends(get_db)):
    p = (await db.execute(select(Product).where(Product.slug == slug, *_visible()))).unique().scalar_one_or_none()
    if not p:
        raise NotFound("محصول یافت نشد.")
    rates, cfg = await pricing.pricing_context(db)
    q = pricing.safe_quote(p, None, rates, cfg)
    vq = [(v, pricing.safe_quote(p, v, rates, cfg)) for v in p.variants if v.is_active]
    related_rows = (await db.execute(select(Product).where(*_visible(), Product.id != p.id, Product.category_id == p.category_id)
                                     .order_by(Product.sales_count.desc()).limit(8))).unique().scalars().all()
    data = S.product_detail(p, q, vq)
    data["related"] = await _cards(db, related_rows)
    return ok(data)


@router.get("/home", summary="داده‌های صفحه اصلی")
async def home(db: AsyncSession = Depends(get_db)):
    async def section(order, extra=None, limit=8):
        stmt = select(Product).where(*_visible())
        if extra is not None:
            stmt = stmt.where(extra)
        return await _cards(db, (await db.execute(stmt.order_by(order, Product.id.desc()).limit(limit))).unique().scalars().all())

    store = await get_setting(db, "store")
    cats = (await db.execute(select(Category).where(Category.is_active.is_(True), Category.deleted_at.is_(None), Category.parent_id.is_(None))
                             .order_by(Category.sort_order).limit(12))).scalars().all()
    return ok({
        "banners": store.get("banners", []),
        "categories": [S.category(c) for c in cats],
        "featured": await section(Product.sales_count.desc(), Product.is_featured.is_(True)),
        "bestsellers": await section(Product.sales_count.desc()),
        "newest": await section(Product.created_at.desc()),
        "offers": await section(Product.discount_percent.desc(), Product.discount_percent > 0),
        "bots": {"telegram": f"https://t.me/{settings.TG_BOT_USERNAME}" if settings.TG_BOT_USERNAME else None,
                 "bale": f"https://ble.ir/{settings.BALE_BOT_USERNAME}" if settings.BALE_BOT_USERNAME else None},
    })


@router.get("/pages/{key}", summary="صفحات محتوایی (قوانین، درباره ما، تماس)")
async def page(key: str, db: AsyncSession = Depends(get_db)):
    store = await get_setting(db, "store")
    if key == "contact":
        return ok({"key": key, "contact": store.get("contact", {})})
    content = (store.get("pages") or {}).get(key) or DEFAULT_PAGES.get(key)
    if not content:
        raise NotFound("صفحه یافت نشد.")
    return ok({"key": key, "content": content})
