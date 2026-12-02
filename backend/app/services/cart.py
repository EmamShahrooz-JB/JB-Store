from __future__ import annotations

import re

from dataclasses import dataclass, field
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, NotFound, ValidationFailed
from app.core.money import ZERO
from app.models import Cart, CartItem, Product, ProductVariant
from app.services import coupons, pricing


async def get_cart(db: AsyncSession, user_id: int) -> Cart:
    await db.flush()  # never let populate_existing discard pending changes
    await db.execute(insert(Cart).values(user_id=user_id).on_conflict_do_nothing(index_elements=["user_id"]))
    return (await db.execute(select(Cart).where(Cart.user_id == user_id).execution_options(populate_existing=True))).scalar_one()


def product_purchasable(p: Product | None) -> bool:
    return bool(p and p.status == "active" and p.is_visible and p.deleted_at is None)


async def _load(db, product_id: int, variant_id: int | None) -> tuple[Product, ProductVariant | None]:
    product = await db.get(Product, product_id)
    if not product_purchasable(product):
        raise NotFound("محصول یافت نشد یا در حال حاضر قابل خرید نیست.")
    variant = None
    if variant_id is not None:
        variant = await db.get(ProductVariant, variant_id)
        if not variant or variant.product_id != product.id or not variant.is_active:
            raise NotFound("گزینه انتخاب‌شده معتبر نیست.")
    elif product.variants and any(v.is_active for v in product.variants):
        raise ValidationFailed("لطفاً یکی از گزینه‌های محصول را انتخاب کنید.", code="variant_required")
    return product, variant


def _check_qty(product: Product, variant: ProductVariant | None, qty: int) -> None:
    if qty < 1:
        raise ValidationFailed("تعداد نامعتبر است.")
    if not product.allow_quantity and qty > 1:
        raise ValidationFailed("این محصول فقط به صورت تکی قابل خرید است.")
    if qty > product.max_per_order:
        raise ValidationFailed(f"حداکثر تعداد مجاز برای این محصول {product.max_per_order} عدد است.")
    stock = variant.stock if (variant and variant.stock is not None) else product.stock
    if stock is not None and qty > stock:
        raise AppError("موجودی کافی نیست.", code="out_of_stock", status_code=409, details={"available": stock})


def _validate_input(product: Product, customer_input: dict | None) -> dict | None:
    fields = product.required_fields or []
    data = {}
    for f in fields:
        key = f.get("key")
        val = (customer_input or {}).get(key)
        if f.get("required", True) and not (isinstance(val, str) and val.strip()):
            raise ValidationFailed(f"فیلد «{f.get('label', key)}» الزامی است.", code="input_required")
        if val is not None and str(val).strip():
            v = str(val).strip()[:300]
            kind = f.get("type", "text")
            if kind in _FIELD_PATTERNS and not _FIELD_PATTERNS[kind].fullmatch(v):
                raise ValidationFailed(f"مقدار «{f.get('label', key)}» معتبر نیست.", code="input_invalid")
            data[key] = v
    return data or None


_FIELD_PATTERNS = {
    "email": re.compile(r"[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,24}"),
    "url": re.compile(r"https?://\S{3,290}"),
    "tel": re.compile(r"\+?[0-9\- ]{6,20}"),
    "number": re.compile(r"[0-9]{1,30}"),
}


async def add_item(db: AsyncSession, user_id: int, product_id: int, variant_id: int | None, qty: int,
                   customer_input: dict | None = None) -> Cart:
    product, variant = await _load(db, product_id, variant_id)
    cart = await get_cart(db, user_id)
    existing = next((i for i in cart.items if i.product_id == product_id and i.variant_id == variant_id), None)
    new_qty = (existing.quantity if existing else 0) + qty
    if not product.allow_quantity:
        new_qty = 1
    _check_qty(product, variant, new_qty)
    data = _validate_input(product, customer_input)
    if existing:
        existing.quantity = new_qty
        if data:
            existing.customer_input = data
    else:
        cart.items.append(CartItem(product_id=product_id, variant_id=variant_id, quantity=new_qty, customer_input=data))
    await db.flush()
    return cart


async def update_item(db: AsyncSession, user_id: int, item_id: int, qty: int) -> Cart:
    cart = await get_cart(db, user_id)
    item = next((i for i in cart.items if i.id == item_id), None)
    if not item:
        raise NotFound("آیتم در سبد خرید یافت نشد.")
    product, variant = await _load(db, item.product_id, item.variant_id)
    _check_qty(product, variant, qty)
    item.quantity = qty
    await db.flush()
    return cart


async def remove_item(db: AsyncSession, user_id: int, item_id: int) -> Cart:
    cart = await get_cart(db, user_id)
    item = next((i for i in cart.items if i.id == item_id), None)
    if not item:
        raise NotFound("آیتم در سبد خرید یافت نشد.")
    cart.items.remove(item)
    await db.flush()
    return cart


@dataclass
class SummaryLine:
    item: CartItem
    product: Product | None
    variant: ProductVariant | None
    quote: pricing.Quote | None
    line_total: Decimal
    available: bool
    reason: str | None


@dataclass
class CartSummary:
    lines: list[SummaryLine] = field(default_factory=list)
    subtotal: Decimal = ZERO
    discount: Decimal = ZERO
    total: Decimal = ZERO
    coupon_code: str | None = None
    coupon_error: str | None = None
    has_unavailable: bool = False


async def summarize(db: AsyncSession, cart: Cart, user_id: int) -> CartSummary:
    rates, cfg = await pricing.pricing_context(db)
    s = CartSummary(coupon_code=cart.coupon_code)
    for item in cart.items:
        product = await db.get(Product, item.product_id)
        variant = await db.get(ProductVariant, item.variant_id) if item.variant_id else None
        if not product_purchasable(product):
            s.lines.append(SummaryLine(item, product, variant, None, ZERO, False, "محصول غیرفعال شده است"))
            s.has_unavailable = True
            continue
        q = pricing.safe_quote(product, variant, rates, cfg)
        stock = variant.stock if (variant and variant.stock is not None) else product.stock
        reason = q.reason if not q.available else ("موجودی کافی نیست" if stock is not None and item.quantity > stock else None)
        ok = reason is None
        line_total = q.unit_price * item.quantity if ok else ZERO
        s.lines.append(SummaryLine(item, product, variant, q, line_total, ok, reason))
        s.has_unavailable |= not ok
        s.subtotal += line_total
    if cart.coupon_code and s.subtotal > 0:
        try:
            c = await coupons.find(db, cart.coupon_code)
            lines = [coupons.Line(l.product.id, l.product.category_id, l.line_total) for l in s.lines if l.available]
            s.discount = await coupons.evaluate(db, c, user_id, lines, s.subtotal)
        except AppError as exc:
            s.coupon_error = exc.message
    s.total = max(s.subtotal - s.discount, ZERO)
    return s
