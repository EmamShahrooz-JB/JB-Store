"""Blog helpers: slugs, reading time, visibility and serializers."""
from __future__ import annotations

import math
import re
from datetime import datetime, timezone

from sqlalchemy import or_

from app.models import BlogAuthor, BlogCategory, BlogPost
from app.schemas.serializers import dt

SLUG_RE = re.compile(r"^[a-z0-9\u0600-\u06ff]+(?:-[a-z0-9\u0600-\u06ff]+)*$")
_SAFE_URL = re.compile(r"^(/(?!/)[^\s]*|https://[^\s]+)$")


def slugify(text: str, limit: int = 120) -> str:
    """Latin + Persian letters/digits, words joined with '-'; Arabic ي/ك folded to Persian."""
    t = (text or "").strip().lower().replace("ي", "ی").replace("ك", "ک").replace("\u200c", "-")
    t = re.sub(r"[^a-z0-9\u0600-\u06ff]+", "-", t)
    t = re.sub(r"[\u064b-\u065f\u0670]", "", t)  # harakat
    t = re.sub(r"-{2,}", "-", t).strip("-")
    return t[:limit].strip("-")


def safe_url(v: str | None) -> str | None:
    v = (v or "").strip()
    if not v:
        return None
    if not _SAFE_URL.match(v):
        raise ValueError("نشانی باید با / یا https:// شروع شود.")
    return v


def reading_minutes(body: str) -> int:
    words = len(re.findall(r"\S+", body or ""))
    return max(1, math.ceil(words / 200))


def now() -> datetime:
    return datetime.now(timezone.utc)


def public_filter():
    return (BlogPost.status == "published", BlogPost.deleted_at.is_(None), BlogPost.published_at.is_not(None),
            BlogPost.published_at <= now(), or_(BlogPost.category_id.is_(None), BlogCategory.is_active.is_(True)))


def state(p: BlogPost) -> str:
    if p.deleted_at:
        return "deleted"
    if p.status == "published" and p.published_at and p.published_at > now():
        return "scheduled"
    return p.status


def category_out(c: BlogCategory | None, count: int | None = None) -> dict | None:
    if not c:
        return None
    d = {"id": c.id, "slug": c.slug, "name": c.name, "description": c.description}
    if count is not None:
        d["post_count"] = count
    return d


def author_out(a: BlogAuthor | None, full: bool = False) -> dict | None:
    if not a:
        return None
    d = {"id": a.id, "slug": a.slug, "name": a.name, "avatar_url": a.avatar_url}
    if full:
        d["bio"] = a.bio
    return d


def post_card(p: BlogPost) -> dict:
    return {"id": p.id, "slug": p.slug, "title": p.title, "excerpt": p.excerpt, "cover_url": p.cover_url,
            "has_video": bool(p.video_url), "category": category_out(p.category), "author": author_out(p.author),
            "published_at": dt(p.published_at), "reading_minutes": p.reading_minutes, "views": p.views,
            "is_featured": p.is_featured, "tags": p.tags or []}


def post_full(p: BlogPost) -> dict:
    return {**post_card(p), "body": p.body, "video_url": p.video_url, "author": author_out(p.author, full=True),
            "updated_at": dt(p.updated_at), "seo_title": p.seo_title, "seo_description": p.seo_description}


def post_admin(p: BlogPost) -> dict:
    return {**post_full(p), "status": p.status, "state": state(p), "product_ids": p.product_ids or [],
            "category_id": p.category_id, "author_id": p.author_id, "created_at": dt(p.created_at)}
