from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import ok, page_meta
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import NotFound
from app.models import Brand, Category, Product
from app.schemas import serializers as S
from app.services import engagement, pricing
from app.services.settings_service import DEFAULT_PAGES, get_setting

router = APIRouter(tags=["catalog"])


def _visible():
    return (Product.status == "active", Product.is_visible.is_(True), Product.deleted_at.is_(None))


async def _cards(db, products) -> list[dict]:
    rates, cfg = await pricing.pricing_context(db)
    ratings = await engagement.rating_map(db, [p.id for p in products])
    out = []
    for p in products:
        c = S.product_card(p, pricing.safe_quote(p, None, rates, cfg))
        c["rating"], c["review_count"] = ratings.get(p.id, (None, 0))
        out.append(c)
    return out


def normalize_q(q: str) -> str:
    """Arabic/Persian letter variants + half-space so 'كتاب' and 'کتاب' match."""
    return q.strip().replace("ي", "ی").replace("ك", "ک")


def _search_clause(q: str):
    like = f"%{normalize_q(q)}%"
    cat_ids = select(Category.id).where(Category.name.ilike(like))
    return or_(Product.title.ilike(like), Product.short_description.ilike(like), Product.description.ilike(like),
               Product.slug.ilike(like), Product.category_id.in_(cat_ids))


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


MEMORY_CAP = 2000  # price/stock/sale are computed per product (live FX + provider) -> filtered/sorted in memory


@router.get("/products", summary="فهرست/جستجوی محصولات با فیلتر و مرتب‌سازی پیشرفته")
async def products(db: AsyncSession = Depends(get_db), q: str | None = Query(default=None, max_length=100),
                   category: str | None = None, brand: str | None = Query(default=None, max_length=80), featured: bool | None = None,
                   ids: str | None = Query(default=None, max_length=600, description="شناسه‌ها با کاما (حداکثر ۶۰)؛ ترتیب حفظ می‌شود"),
                   min_price: int | None = Query(default=None, ge=0), max_price: int | None = Query(default=None, ge=0),
                   in_stock: bool = False, on_sale: bool = False, min_rating: int | None = Query(default=None, ge=1, le=5),
                   sort: str = Query(default="newest", pattern="^(newest|bestselling|title|discount|price_asc|price_desc|rating)$"),
                   page: int = Query(default=1, ge=1, le=1000), page_size: int = Query(default=20, ge=1, le=60)):
    stmt = select(Product).where(*_visible())
    id_list: list[int] = []
    if ids:
        try:
            id_list = list(dict.fromkeys(int(x) for x in ids.split(",") if x.strip()))[:60]
        except ValueError:
            id_list = []
        if not id_list:
            return ok([], page_meta(page, page_size, 0))
        stmt = stmt.where(Product.id.in_(id_list))
    if q and q.strip():
        stmt = stmt.where(_search_clause(q))
    if category:
        cat = (await db.execute(select(Category).where(Category.slug == category))).scalar_one_or_none()
        if not cat:
            return ok([], page_meta(page, page_size, 0))
        child_ids = (await db.execute(select(Category.id).where(Category.parent_id == cat.id))).scalars().all()
        stmt = stmt.where(Product.category_id.in_([cat.id, *child_ids]))
    if brand:
        stmt = stmt.where(Product.brand_id.in_(select(Brand.id).where(Brand.slug == brand, Brand.is_active.is_(True), Brand.deleted_at.is_(None))))
    if featured is not None:
        stmt = stmt.where(Product.is_featured.is_(featured))
    if min_rating:
        rs = engagement.rating_subquery()
        stmt = stmt.join(rs, rs.c.pid == Product.id).where(rs.c.avg >= min_rating)

    # discount is quoted per product too: a product can be discounted through compare_at_price alone,
    # in which case the stored products.discount_percent column stays empty.
    computed = id_list or in_stock or on_sale or min_price is not None or max_price is not None or sort in ("price_asc", "price_desc", "rating", "discount")
    if computed:
        rows = (await db.execute(stmt.order_by(SORTS["newest"] if sort not in SORTS else SORTS[sort], Product.id.desc())
                                 .limit(MEMORY_CAP))).unique().scalars().all()
        cards = await _cards(db, rows)
        if in_stock:
            cards = [c for c in cards if c["available"]]
        if on_sale:
            cards = [c for c in cards if (c["discount_percent"] and float(c["discount_percent"]) > 0) or c["compare_at_price"]]
        if min_price is not None:
            cards = [c for c in cards if c["price"] is not None and int(c["price"]) >= min_price]
        if max_price is not None:
            cards = [c for c in cards if c["price"] is not None and int(c["price"]) <= max_price]
        if sort in ("price_asc", "price_desc"):
            sign = -1 if sort == "price_desc" else 1
            cards.sort(key=lambda c: (c["price"] is None, sign * int(c["price"] or 0)))
        elif sort == "rating":
            cards.sort(key=lambda c: (c["rating"] is None, -float(c["rating"] or 0), -c["review_count"]))
        elif sort == "discount":
            cards.sort(key=lambda c: -int(c["discount_percent"] or 0))
        if id_list and sort == "newest":
            pos = {pid: i for i, pid in enumerate(id_list)}
            cards.sort(key=lambda c: pos.get(c["id"], 999))
        return ok(cards[(page - 1) * page_size: page * page_size], page_meta(page, page_size, len(cards)))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(SORTS[sort], Product.id.desc()).offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    return ok(await _cards(db, rows), page_meta(page, page_size, total))


@router.get("/search/suggest", summary="پیشنهاد زنده جستجو")
async def search_suggest(q: str = Query(min_length=1, max_length=60), db: AsyncSession = Depends(get_db)):
    term = normalize_q(q)
    if len(term) < 2:
        return ok({"products": [], "categories": []})
    rows = (await db.execute(select(Product).where(*_visible(), _search_clause(term))
                             .order_by(Product.title.ilike(f"{term}%").desc(), Product.sales_count.desc()).limit(6))).unique().scalars().all()
    cats = (await db.execute(select(Category).where(Category.is_active.is_(True), Category.deleted_at.is_(None),
                                                    Category.name.ilike(f"%{term}%")).limit(4))).scalars().all()
    cards = await _cards(db, rows)
    return ok({"products": [{k: c[k] for k in ("id", "slug", "title", "image_url", "price", "available", "category")} for c in cards],
               "categories": [{"slug": c.slug, "name": c.name} for c in cats]})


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
    summary = await engagement.rating_summary(db, p.id)
    data["rating"], data["review_count"], data["rating_distribution"] = summary["average"], summary["count"], summary["distribution"]
    data["related"] = await _cards(db, related_rows)
    # "similar": other categories' products that share title words — complements same-category "related"
    words = [w for w in normalize_q(p.title).split() if len(w) > 2][:4]
    similar_rows = []
    if words:
        similar_rows = (await db.execute(select(Product).where(*_visible(), Product.id != p.id,
                                                               Product.id.notin_([r.id for r in related_rows]),
                                                               or_(*[Product.title.ilike(f"%{w}%") for w in words]))
                                         .order_by(Product.sales_count.desc()).limit(8))).unique().scalars().all()
    data["similar"] = await _cards(db, similar_rows)
    return ok(data)


@router.get("/home", summary="داده‌های صفحه اصلی")
async def home(db: AsyncSession = Depends(get_db)):
    async def section(order, extra=None, limit=8):
        stmt = select(Product).where(*_visible())
        if extra is not None:
            stmt = stmt.where(extra)
        order = order if isinstance(order, tuple) else (order,)
        return await _cards(db, (await db.execute(stmt.order_by(*order, Product.id.desc()).limit(limit))).unique().scalars().all())

    store = await get_setting(db, "store")
    cats = (await db.execute(select(Category).where(Category.is_active.is_(True), Category.deleted_at.is_(None), Category.parent_id.is_(None))
                             .order_by(Category.sort_order).limit(12))).scalars().all()
    return ok({
        "banners": store.get("banners", []),
        "categories": [S.category(c) for c in cats],
        "featured": await section(Product.sales_count.desc(), Product.is_featured.is_(True)),
        "bestsellers": await section(Product.sales_count.desc()),
        "newest": await section(Product.created_at.desc()),
        "offers": await section((Product.discount_percent.desc().nulls_last(), Product.compare_at_price.desc().nulls_last()),
                                or_(Product.discount_percent > 0, Product.compare_at_price.isnot(None))),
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
    if key == "trust":
        return ok({"key": key, "content": content, "trust": store.get("trust") or {}})
    return ok({"key": key, "content": content})
