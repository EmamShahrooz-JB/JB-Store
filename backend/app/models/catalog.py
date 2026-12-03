from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, ForeignMoney, IdMixin, Money, TimestampMixin

if TYPE_CHECKING:  # pragma: no cover
    from app.models.marketing import Brand


class Category(IdMixin, TimestampMixin, Base):
    __tablename__ = "categories"
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(120))
    slug: Mapped[str] = mapped_column(String(140), unique=True)
    description: Mapped[str | None] = mapped_column(Text)
    icon: Mapped[str | None] = mapped_column(String(64))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Provider(IdMixin, TimestampMixin, Base):
    __tablename__ = "providers"
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    last_check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_check_ok: Mapped[bool | None] = mapped_column(Boolean)
    last_error: Mapped[str | None] = mapped_column(Text)
    balance: Mapped[Decimal | None] = mapped_column(ForeignMoney)
    balance_currency: Mapped[str | None] = mapped_column(String(8))
    config: Mapped[dict | None] = mapped_column(JSONB)  # non-secret settings only


class ProviderProduct(IdMixin, TimestampMixin, Base):
    __tablename__ = "provider_products"
    __table_args__ = (UniqueConstraint("provider_id", "external_id", name="uq_provider_product_ext"),)
    provider_id: Mapped[int] = mapped_column(ForeignKey("providers.id", ondelete="RESTRICT"), index=True)
    external_id: Mapped[str] = mapped_column(String(128))
    title: Mapped[str] = mapped_column(String(255))
    category_external_id: Mapped[str | None] = mapped_column(String(128))
    cost_price: Mapped[Decimal | None] = mapped_column(ForeignMoney)
    currency: Mapped[str] = mapped_column(String(8), default="USD")
    in_stock: Mapped[bool] = mapped_column(Boolean, default=True)
    stock: Mapped[int | None] = mapped_column(Integer)
    raw: Mapped[dict | None] = mapped_column(JSONB)
    synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Product(IdMixin, TimestampMixin, Base):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("stock IS NULL OR stock >= 0", name="stock_non_negative"),
        CheckConstraint("cost_price IS NULL OR cost_price >= 0", name="cost_non_negative"),
        CheckConstraint("fixed_price IS NULL OR fixed_price > 0", name="fixed_price_positive"),
        CheckConstraint("discount_percent IS NULL OR (discount_percent >= 0 AND discount_percent < 100)", name="discount_range"),
        Index("ix_products_listing", "status", "is_visible", "category_id"),
    )
    category_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id", ondelete="SET NULL"))
    brand_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id", ondelete="SET NULL"), index=True)
    slug: Mapped[str] = mapped_column(String(160), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    short_description: Mapped[str | None] = mapped_column(String(300))
    description: Mapped[str | None] = mapped_column(Text)
    image_url: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(16), default="active", server_default="active")  # active|inactive
    is_visible: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    fulfillment_type: Mapped[str] = mapped_column(String(16), default="manual", server_default="manual")  # provider|manual
    provider_id: Mapped[int | None] = mapped_column(ForeignKey("providers.id", ondelete="SET NULL"))
    provider_product_id: Mapped[int | None] = mapped_column(ForeignKey("provider_products.id", ondelete="SET NULL"))
    cost_price: Mapped[Decimal | None] = mapped_column(ForeignMoney)
    cost_currency: Mapped[str] = mapped_column(String(8), default="USD", server_default="USD")
    profit_percent: Mapped[Decimal | None] = mapped_column(ForeignMoney)
    extra_fee: Mapped[Decimal] = mapped_column(Money, default=0, server_default="0")
    fixed_price: Mapped[Decimal | None] = mapped_column(Money)
    compare_at_price: Mapped[Decimal | None] = mapped_column(Money)
    discount_percent: Mapped[Decimal | None] = mapped_column(ForeignMoney)
    stock: Mapped[int | None] = mapped_column(Integer)  # NULL = unlimited / provider-managed
    allow_quantity: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    max_per_order: Mapped[int] = mapped_column(Integer, default=10, server_default="10")
    delivery_time: Mapped[str | None] = mapped_column(String(80))
    specs: Mapped[list | None] = mapped_column(JSONB)  # [{"label":..., "value":...}]
    required_fields: Mapped[list | None] = mapped_column(JSONB)  # customer inputs e.g. account email
    sales_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    category: Mapped[Category | None] = relationship(lazy="joined")
    brand: Mapped["Brand | None"] = relationship(lazy="joined")  # noqa: F821
    images: Mapped[list["ProductImage"]] = relationship(lazy="selectin", order_by="ProductImage.sort_order")
    variants: Mapped[list["ProductVariant"]] = relationship(lazy="selectin", order_by="ProductVariant.sort_order")
    provider: Mapped[Provider | None] = relationship(lazy="joined")
    provider_product: Mapped[ProviderProduct | None] = relationship(lazy="joined")


class ProductImage(IdMixin, Base):
    __tablename__ = "product_images"
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    url: Mapped[str] = mapped_column(String(500))
    alt: Mapped[str | None] = mapped_column(String(200))
    sort_order: Mapped[int] = mapped_column(Integer, default=0)


class ProductVariant(IdMixin, TimestampMixin, Base):
    __tablename__ = "product_variants"
    __table_args__ = (CheckConstraint("stock IS NULL OR stock >= 0", name="variant_stock_non_negative"),)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    sku: Mapped[str | None] = mapped_column(String(64))
    provider_external_id: Mapped[str | None] = mapped_column(String(128))
    cost_price: Mapped[Decimal | None] = mapped_column(ForeignMoney)
    fixed_price: Mapped[Decimal | None] = mapped_column(Money)
    stock: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
