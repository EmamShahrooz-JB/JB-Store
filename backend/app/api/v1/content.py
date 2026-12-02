"""Public content: blog, help-center index, store status (maintenance) and public trust stats."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import client_ip
from app.api.responses import ok, page_meta
from app.api.v1.catalog import _cards, _visible, normalize_q
from app.core.database import get_db
from app.core.errors import NotFound, RateLimited
from app.core.ratelimit import hit
from app.models import BlogAuthor, BlogCategory, BlogPost, Category, Order, Product, ProductReview
from app.services import blog, site
from app.services.settings_service import DEFAULT_PAGES, get_setting

router = APIRouter(tags=["content"])

# Public content pages (keys usable by GET /pages/{key}). Contact is served separately.
PUBLIC_PAGES = ("about", "faq", "guide", "delivery", "returns", "warranty", "payment-methods", "cancellation",
                "terms", "terms-of-sale", "privacy", "cookies", "disputes", "trust")


# ------------------------------------------------------------------ status / stats / pages
@router.get("/site/status", summary="وضعیت فروشگاه (باز، در حال به‌روزرسانی، غیرفعال)")
async def site_status(db: AsyncSession = Depends(get_db)):
    return ok(await site.status(db))


@router.get("/stats/public", summary="آمار واقعی و عمومی فروشگاه برای صفحهٔ چرا JB")
async def public_stats(db: AsyncSession = Depends(get_db)):
    products = (await db.execute(select(func.count()).select_from(Product).where(*_visible()))).scalar_one()
    categories = (await db.execute(select(func.count()).select_from(Category).where(
        Category.is_active.is_(True), Category.deleted_at.is_(None)))).scalar_one()
    completed = (await db.execute(select(func.count()).select_from(Order).where(Order.status == "completed"))).scalar_one()
    customers = (await db.execute(select(func.count(func.distinct(Order.user_id))).where(Order.status == "completed"))).scalar_one()
    avg, cnt = (await db.execute(select(func.avg(ProductReview.rating), func.count()).where(ProductReview.status == "approved"))).one()
    return ok({"products": products, "categories": categories, "completed_orders": completed, "customers": customers,
               "reviews": cnt, "average_rating": f"{float(avg):.1f}" if avg else None})


@router.get("/pages", summary="فهرست صفحات محتوایی (برای مرکز راهنما و جستجو)")
async def pages(db: AsyncSession = Depends(get_db)):
    store = await get_setting(db, "store")
    own = store.get("pages") or {}
    out = []
    for k in PUBLIC_PAGES:
        c = own.get(k) or DEFAULT_PAGES.get(k)
        if not c:
            continue
        if isinstance(c, str):
            c = {"title": k, "body": c}
        out.append({"key": k, "title": c.get("title") or k, "body": c.get("body") or ""})
    return ok(out)


# ------------------------------------------------------------------ blog
def _public():
    return select(BlogPost).outerjoin(BlogCategory, BlogCategory.id == BlogPost.category_id).where(*blog.public_filter())


@router.get("/blog/categories", summary="دسته‌های وبلاگ با تعداد مطالب")
async def blog_categories(db: AsyncSession = Depends(get_db)):
    counts = dict((await db.execute(select(BlogPost.category_id, func.count()).outerjoin(BlogCategory, BlogCategory.id == BlogPost.category_id)
                                    .where(*blog.public_filter()).group_by(BlogPost.category_id))).all())
    cats = (await db.execute(select(BlogCategory).where(BlogCategory.is_active.is_(True))
                             .order_by(BlogCategory.sort_order, BlogCategory.id))).scalars().all()
    return ok([blog.category_out(c, counts.get(c.id, 0)) for c in cats])


@router.get("/blog/posts", summary="مطالب منتشرشدهٔ وبلاگ")
async def blog_posts(db: AsyncSession = Depends(get_db), category: str | None = Query(default=None, max_length=80),
                     author: str | None = Query(default=None, max_length=80), tag: str | None = Query(default=None, max_length=40),
                     q: str | None = Query(default=None, max_length=80), featured: bool = False,
                     sort: str = Query(default="newest", pattern="^(newest|popular)$"),
                     page: int = Query(1, ge=1, le=500), page_size: int = Query(12, ge=1, le=48)):
    stmt = _public()
    if category:
        stmt = stmt.where(BlogCategory.slug == category)
    if author:
        stmt = stmt.join(BlogAuthor, BlogAuthor.id == BlogPost.author_id).where(BlogAuthor.slug == author)
    if tag:
        stmt = stmt.where(BlogPost.tags.contains([tag.strip()]))
    if featured:
        stmt = stmt.where(BlogPost.is_featured.is_(True))
    if q and q.strip():
        like = f"%{normalize_q(q)}%"
        stmt = stmt.where(or_(func.replace(func.replace(BlogPost.title, "ي", "ی"), "ك", "ک").ilike(like),
                              BlogPost.excerpt.ilike(like), BlogPost.body.ilike(like)))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    order = (BlogPost.views.desc(), BlogPost.published_at.desc()) if sort == "popular" else (BlogPost.published_at.desc(), BlogPost.id.desc())
    rows = (await db.execute(stmt.order_by(*order).offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    return ok([blog.post_card(p) for p in rows], page_meta(page, page_size, total))


@router.get("/blog/posts/{slug}", summary="جزئیات مقاله + مطالب و محصولات مرتبط")
async def blog_post(slug: str, request: Request, db: AsyncSession = Depends(get_db)):
    p = (await db.execute(_public().where(BlogPost.slug == slug))).unique().scalar_one_or_none()
    if not p:
        raise NotFound("مقاله یافت نشد.")
    try:  # one view per visitor per hour; never fails the request
        await hit(f"blogview:{client_ip(request)}:{p.id}", 1, 3600)
        await db.execute(update(BlogPost).where(BlogPost.id == p.id).values(views=BlogPost.views + 1))
        await db.commit()
    except RateLimited:
        pass
    rel_stmt = _public().where(BlogPost.id != p.id)
    rel_stmt = rel_stmt.where(BlogPost.category_id == p.category_id) if p.category_id else rel_stmt
    related = (await db.execute(rel_stmt.order_by(BlogPost.published_at.desc()).limit(3))).unique().scalars().all()
    products = []
    ids = [int(i) for i in (p.product_ids or []) if str(i).isdigit()][:8]
    if ids:
        rows = (await db.execute(select(Product).where(Product.id.in_(ids), *_visible()))).unique().scalars().all()
        rows.sort(key=lambda x: ids.index(x.id))
        products = await _cards(db, rows)
    return ok({**blog.post_full(p), "related": [blog.post_card(r) for r in related], "products": products})


@router.get("/blog/authors/{slug}", summary="نویسندهٔ وبلاگ")
async def blog_author(slug: str, db: AsyncSession = Depends(get_db)):
    a = (await db.execute(select(BlogAuthor).where(BlogAuthor.slug == slug, BlogAuthor.is_active.is_(True)))).scalar_one_or_none()
    if not a:
        raise NotFound("نویسنده یافت نشد.")
    cnt = (await db.execute(select(func.count()).select_from(_public().where(BlogPost.author_id == a.id).subquery()))).scalar_one()
    return ok({**blog.author_out(a, full=True), "post_count": cnt})


@router.get("/blog/sitemap", summary="نشانی مطالب برای sitemap.xml")
async def blog_sitemap(db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(BlogPost.slug, BlogPost.updated_at).outerjoin(BlogCategory, BlogCategory.id == BlogPost.category_id)
                             .where(*blog.public_filter()).order_by(BlogPost.published_at.desc()).limit(5000))).all()
    return ok([{"slug": s, "updated_at": u.isoformat()} for s, u in rows])
