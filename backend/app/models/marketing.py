"""Phase 3: brands, campaigns, customer refund requests, broadcasts and lightweight daily analytics."""
from __future__ import annotations

from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, IdMixin, TimestampMixin

if TYPE_CHECKING:  # pragma: no cover
    from app.models.commerce import Order


class Brand(IdMixin, TimestampMixin, Base):
    __tablename__ = "brands"
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    name_en: Mapped[str | None] = mapped_column(String(80))
    description: Mapped[str | None] = mapped_column(Text)
    logo_url: Mapped[str | None] = mapped_column(String(500))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Campaign(IdMixin, TimestampMixin, Base):
    """Landing page for a festival/campaign. Prices stay product-level; the campaign curates and schedules."""
    __tablename__ = "campaigns"
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    title: Mapped[str] = mapped_column(String(160))
    subtitle: Mapped[str | None] = mapped_column(String(300))
    description: Mapped[str | None] = mapped_column(Text)
    banner_url: Mapped[str | None] = mapped_column(String(500))
    accent: Mapped[str] = mapped_column(String(16), default="brand", server_default="brand")
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    product_ids: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    category_ids: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    coupon_code: Mapped[str | None] = mapped_column(String(40))
    show_on_home: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RefundRequest(IdMixin, TimestampMixin, Base):
    """Customer-initiated refund request. Approval performs the (idempotent) wallet refund of the order."""
    __tablename__ = "refund_requests"
    __table_args__ = (Index("ix_refund_requests_status", "status", "created_at"),)
    number: Mapped[str] = mapped_column(String(20), unique=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    reason: Mapped[str] = mapped_column(String(24))  # not_delivered|invalid_code|wrong_item|duplicate|other
    description: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), default="pending", server_default="pending")  # pending|approved|rejected|cancelled
    admin_note: Mapped[str | None] = mapped_column(Text)
    resolved_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    refund_id: Mapped[int | None] = mapped_column(ForeignKey("refunds.id", ondelete="SET NULL"))
    order: Mapped["Order"] = relationship(lazy="joined")  # noqa: F821


class Broadcast(IdMixin, TimestampMixin, Base):
    __tablename__ = "broadcasts"
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(String(300))
    audience: Mapped[str] = mapped_column(String(16))  # all|buyers|non_buyers|inactive|users
    audience_params: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    channels: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    status: Mapped[str] = mapped_column(String(16), default="queued", server_default="queued")  # queued|running|done|failed|cancelled
    total: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    sent: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    cursor: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    last_error: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AnalyticsDaily(Base):
    """Aggregated counters (no per-visitor rows => no personal data). metric: product_view|blog_view|search|search_zero|cart_add."""
    __tablename__ = "analytics_daily"
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    metric: Mapped[str] = mapped_column(String(24), primary_key=True)
    key: Mapped[str] = mapped_column(String(120), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
