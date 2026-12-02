"""Blog / magazine: categories (guides, news, tutorials, reviews, videos), authors and posts."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, IdMixin, TimestampMixin


class BlogCategory(IdMixin, TimestampMixin, Base):
    __tablename__ = "blog_categories"
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str | None] = mapped_column(String(400))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")


class BlogAuthor(IdMixin, TimestampMixin, Base):
    __tablename__ = "blog_authors"
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    bio: Mapped[str | None] = mapped_column(String(600))
    avatar_url: Mapped[str | None] = mapped_column(String(500))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")


class BlogPost(IdMixin, TimestampMixin, Base):
    """status: draft|published|archived. A published post with a future published_at is 'scheduled'."""
    __tablename__ = "blog_posts"
    __table_args__ = (Index("ix_blog_posts_public", "status", "published_at"),)
    slug: Mapped[str] = mapped_column(String(160), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    excerpt: Mapped[str | None] = mapped_column(String(500))
    body: Mapped[str] = mapped_column(Text, default="")
    cover_url: Mapped[str | None] = mapped_column(String(500))
    video_url: Mapped[str | None] = mapped_column(String(500))
    category_id: Mapped[int | None] = mapped_column(ForeignKey("blog_categories.id", ondelete="SET NULL"), index=True)
    author_id: Mapped[int | None] = mapped_column(ForeignKey("blog_authors.id", ondelete="SET NULL"), index=True)
    status: Mapped[str] = mapped_column(String(16), default="draft", server_default="draft")
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    tags: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    product_ids: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    reading_minutes: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    views: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    seo_title: Mapped[str | None] = mapped_column(String(200))
    seo_description: Mapped[str | None] = mapped_column(String(320))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    category: Mapped[BlogCategory | None] = relationship(lazy="joined")
    author: Mapped[BlogAuthor | None] = relationship(lazy="joined")
