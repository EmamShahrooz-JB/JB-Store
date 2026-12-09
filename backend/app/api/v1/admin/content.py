"""Blog management (posts, categories, authors) — permission content.manage. Posts are soft-deleted."""
from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, require_perm
from app.api.responses import ok, page_meta
from app.api.v1.admin.common import log
from app.core.database import get_db
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.models import BlogAuthor, BlogCategory, BlogPost, Product
from app.services import blog
from app.services.uploads import save_upload

router = APIRouter(prefix="/blog")
PERM = require_perm("content.manage")


def _slug(v: str | None) -> str | None:
    if v in (None, ""):
        return None
    v = blog.slugify(v)
    if not v or not blog.SLUG_RE.match(v):
        raise ValueError("نامک فقط حروف فارسی/انگلیسی کوچک، عدد و خط تیره.")
    return v


class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    slug: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=400)
    sort_order: int = Field(default=0, ge=0, le=9999)
    is_active: bool = True
    _s = field_validator("slug")(lambda cls, v: _slug(v))


class AuthorIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    slug: str | None = Field(default=None, max_length=80)
    bio: str | None = Field(default=None, max_length=600)
    avatar_url: str | None = Field(default=None, max_length=500)
    user_id: int | None = Field(default=None, ge=1)
    is_active: bool = True
    _s = field_validator("slug")(lambda cls, v: _slug(v))
    _u = field_validator("avatar_url")(lambda cls, v: blog.safe_url(v))


class PostIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    slug: str | None = Field(default=None, max_length=160)
    excerpt: str | None = Field(default=None, max_length=500)
    body: str = Field(default="", max_length=100_000)
    cover_url: str | None = Field(default=None, max_length=500)
    video_url: str | None = Field(default=None, max_length=500)
    category_id: int | None = Field(default=None, ge=1)
    author_id: int | None = Field(default=None, ge=1)
    status: str = Field(default="draft", pattern="^(draft|published|archived)$")
    published_at: datetime | None = None
    is_featured: bool = False
    tags: list[str] = Field(default_factory=list, max_length=12)
    product_ids: list[int] = Field(default_factory=list, max_length=8)
    seo_title: str | None = Field(default=None, max_length=200)
    seo_description: str | None = Field(default=None, max_length=320)
    _s = field_validator("slug")(lambda cls, v: _slug(v))
    _u = field_validator("cover_url", "video_url")(lambda cls, v: blog.safe_url(v))

    @field_validator("published_at")
    @classmethod
    def _tz(cls, v: datetime | None) -> datetime | None:
        if v is not None and v.tzinfo is None:
            from zoneinfo import ZoneInfo
            v = v.replace(tzinfo=ZoneInfo("Asia/Tehran"))
        return v

    @field_validator("tags")
    @classmethod
    def _tags(cls, v: list[str]) -> list[str]:
        out: list[str] = []
        for t in v:
            t = " ".join(str(t).split())[:40]
            if t and t not in out:
                out.append(t)
        return out


# ------------------------------------------------------------------ categories
@router.get("/categories")
async def categories(auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    counts = dict((await db.execute(select(BlogPost.category_id, func.count()).where(BlogPost.deleted_at.is_(None))
                                    .group_by(BlogPost.category_id))).all())
    rows = (await db.execute(select(BlogCategory).order_by(BlogCategory.sort_order, BlogCategory.id))).scalars().all()
    return ok([{**blog.category_out(c, counts.get(c.id, 0)), "sort_order": c.sort_order, "is_active": c.is_active} for c in rows])


async def _unique(db, model, slug: str, exclude: int | None = None):
    q = select(model.id).where(model.slug == slug)
    if exclude:
        q = q.where(model.id != exclude)
    if (await db.execute(q)).first():
        raise Conflict("این نامک قبلاً استفاده شده است.", code="slug_taken")


@router.post("/categories")
async def create_category(body: CategoryIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    slug = body.slug or blog.slugify(body.name)
    await _unique(db, BlogCategory, slug)
    c = BlogCategory(slug=slug, name=body.name.strip(), description=body.description, sort_order=body.sort_order, is_active=body.is_active)
    db.add(c)
    await db.flush()
    await log(db, request, auth, "blog.category_create", "blog_category", c.id, None, {"slug": slug})
    await db.commit()
    return ok(blog.category_out(c))


@router.put("/categories/{cid}")
async def update_category(cid: int, body: CategoryIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    c = await db.get(BlogCategory, cid)
    if not c:
        raise NotFound("دسته یافت نشد.")
    slug = body.slug or c.slug
    await _unique(db, BlogCategory, slug, cid)
    before = blog.category_out(c)
    c.slug, c.name, c.description, c.sort_order, c.is_active = slug, body.name.strip(), body.description, body.sort_order, body.is_active
    await log(db, request, auth, "blog.category_update", "blog_category", cid, before, blog.category_out(c))
    await db.commit()
    return ok(blog.category_out(c))


# ------------------------------------------------------------------ authors
@router.get("/authors")
async def authors(auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    counts = dict((await db.execute(select(BlogPost.author_id, func.count()).where(BlogPost.deleted_at.is_(None))
                                    .group_by(BlogPost.author_id))).all())
    rows = (await db.execute(select(BlogAuthor).order_by(BlogAuthor.id))).scalars().all()
    return ok([{**blog.author_out(a, full=True), "user_id": a.user_id, "is_active": a.is_active, "post_count": counts.get(a.id, 0)} for a in rows])


async def _save_author(db, a: BlogAuthor, body: AuthorIn):
    slug = body.slug or a.slug or blog.slugify(body.name)
    if not slug:
        raise ValidationFailed("نامک نویسنده را وارد کنید.")
    await _unique(db, BlogAuthor, slug, a.id)
    if body.user_id:
        taken = (await db.execute(select(BlogAuthor.id).where(BlogAuthor.user_id == body.user_id, BlogAuthor.id != (a.id or 0)))).first()
        if taken:
            raise Conflict("این کاربر قبلاً به نویسندهٔ دیگری متصل شده است.")
    a.slug, a.name, a.bio, a.avatar_url, a.user_id, a.is_active = slug, body.name.strip(), body.bio, body.avatar_url, body.user_id, body.is_active


@router.post("/authors")
async def create_author(body: AuthorIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    a = BlogAuthor()
    await _save_author(db, a, body)
    db.add(a)
    await db.flush()
    await log(db, request, auth, "blog.author_create", "blog_author", a.id, None, {"slug": a.slug})
    await db.commit()
    return ok(blog.author_out(a, full=True))


@router.put("/authors/{aid}")
async def update_author(aid: int, body: AuthorIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    a = await db.get(BlogAuthor, aid)
    if not a:
        raise NotFound("نویسنده یافت نشد.")
    before = blog.author_out(a, full=True)
    await _save_author(db, a, body)
    await log(db, request, auth, "blog.author_update", "blog_author", aid, before, blog.author_out(a, full=True))
    await db.commit()
    return ok(blog.author_out(a, full=True))


# ------------------------------------------------------------------ posts
@router.get("/posts")
async def posts(auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db),
                state: str | None = Query(default=None, pattern="^(draft|published|scheduled|archived|deleted)$"),
                category_id: int | None = None, q: str | None = Query(default=None, max_length=80),
                page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)):
    stmt = select(BlogPost)
    now = blog.now()
    if state == "deleted":
        stmt = stmt.where(BlogPost.deleted_at.is_not(None))
    else:
        stmt = stmt.where(BlogPost.deleted_at.is_(None))
        if state == "scheduled":
            stmt = stmt.where(BlogPost.status == "published", BlogPost.published_at > now)
        elif state == "published":
            stmt = stmt.where(BlogPost.status == "published", BlogPost.published_at <= now)
        elif state:
            stmt = stmt.where(BlogPost.status == state)
    if category_id:
        stmt = stmt.where(BlogPost.category_id == category_id)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(BlogPost.title.ilike(like), BlogPost.slug.ilike(like)))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(BlogPost.updated_at.desc()).offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    counts = {}
    for st in ("draft", "published", "scheduled", "archived"):
        cq = select(func.count()).select_from(BlogPost).where(BlogPost.deleted_at.is_(None))
        cq = (cq.where(BlogPost.status == "published", BlogPost.published_at > now) if st == "scheduled" else
              cq.where(BlogPost.status == "published", BlogPost.published_at <= now) if st == "published" else cq.where(BlogPost.status == st))
        counts[st] = (await db.execute(cq)).scalar_one()
    counts["all"] = (await db.execute(select(func.count()).select_from(BlogPost).where(BlogPost.deleted_at.is_(None)))).scalar_one()
    counts["deleted"] = (await db.execute(select(func.count()).select_from(BlogPost).where(BlogPost.deleted_at.is_not(None)))).scalar_one()
    meta = page_meta(page, page_size, total)
    meta["counts"] = counts
    return ok([{k: v for k, v in blog.post_admin(p).items() if k != "body"} for p in rows], meta)


@router.get("/posts/{pid}")
async def get_post(pid: int, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = await db.get(BlogPost, pid)
    if not p:
        raise NotFound("مطلب یافت نشد.")
    return ok(blog.post_admin(p))


async def _apply(db: AsyncSession, p: BlogPost, body: PostIn):
    slug = body.slug or p.slug or blog.slugify(body.title)
    if not slug:
        raise ValidationFailed("نامک مطلب را وارد کنید.")
    if slug in ("category", "author", "feed"):
        raise ValidationFailed("این نامک رزرو شده است؛ نامک دیگری انتخاب کنید.")
    await _unique(db, BlogPost, slug, p.id)
    if body.category_id and not await db.get(BlogCategory, body.category_id):
        raise ValidationFailed("دستهٔ انتخاب‌شده وجود ندارد.")
    if body.author_id and not await db.get(BlogAuthor, body.author_id):
        raise ValidationFailed("نویسندهٔ انتخاب‌شده وجود ندارد.")
    ids = list(dict.fromkeys(body.product_ids))
    if ids:
        found = set((await db.execute(select(Product.id).where(Product.id.in_(ids), Product.deleted_at.is_(None)))).scalars().all())
        missing = [i for i in ids if i not in found]
        if missing:
            raise ValidationFailed(f"محصول با شناسهٔ {missing[0]} یافت نشد.")
    if body.status == "published" and len(body.body.strip()) < 50:
        raise ValidationFailed("متن مطلب برای انتشار خیلی کوتاه است.")
    p.slug, p.title, p.excerpt, p.body = slug, body.title.strip(), (body.excerpt or "").strip() or None, body.body
    p.cover_url, p.video_url, p.category_id, p.author_id = body.cover_url, body.video_url, body.category_id, body.author_id
    p.is_featured, p.tags, p.product_ids = body.is_featured, body.tags, ids
    p.seo_title, p.seo_description = body.seo_title, body.seo_description
    p.reading_minutes = blog.reading_minutes(body.body)
    if body.status == "published":
        p.published_at = body.published_at or p.published_at or blog.now()
    elif body.published_at:
        p.published_at = body.published_at
    p.status = body.status


@router.post("/posts")
async def create_post(body: PostIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = BlogPost(created_by=auth.user.id, views=0)
    await _apply(db, p, body)
    db.add(p)
    await db.flush()
    await log(db, request, auth, "blog.post_create", "blog_post", p.id, None, {"slug": p.slug, "status": p.status})
    await db.commit()
    p = await db.get(BlogPost, p.id, populate_existing=True)
    return ok(blog.post_admin(p))


@router.put("/posts/{pid}")
async def update_post(pid: int, body: PostIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = await db.get(BlogPost, pid)
    if not p or p.deleted_at:
        raise NotFound("مطلب یافت نشد.")
    before = {"slug": p.slug, "status": p.status, "title": p.title}
    await _apply(db, p, body)
    await log(db, request, auth, "blog.post_update", "blog_post", pid, before, {"slug": p.slug, "status": p.status, "title": p.title})
    await db.commit()
    p = await db.get(BlogPost, pid, populate_existing=True)
    return ok(blog.post_admin(p))


@router.delete("/posts/{pid}", summary="حذف نرم مطلب (قابل بازگردانی)")
async def delete_post(pid: int, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = await db.get(BlogPost, pid)
    if not p:
        raise NotFound("مطلب یافت نشد.")
    if not p.deleted_at:
        p.deleted_at = blog.now()
        await log(db, request, auth, "blog.post_delete", "blog_post", pid, {"slug": p.slug}, None)
        await db.commit()
    return ok({"id": pid, "deleted": True})


@router.post("/posts/{pid}/restore")
async def restore_post(pid: int, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    p = await db.get(BlogPost, pid)
    if not p:
        raise NotFound("مطلب یافت نشد.")
    if p.deleted_at:
        p.deleted_at = None
        p.status = "draft"
        await log(db, request, auth, "blog.post_restore", "blog_post", pid, None, {"slug": p.slug})
        await db.commit()
    return ok({"id": pid, "restored": True})


@router.post("/upload", summary="بارگذاری تصویر کاور/متن مقاله")
async def upload(request: Request, file: UploadFile = File(...), auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    info = await save_upload(file, "blog", images_only=True, db=db)
    url = f"/uploads/{info['path']}"
    await log(db, request, auth, "blog.upload", "blog_upload", None, None, {"url": url})
    await db.commit()
    return ok({"url": url, "size": info["size"]})
