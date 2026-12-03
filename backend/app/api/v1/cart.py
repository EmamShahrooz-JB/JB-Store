from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, current_auth
from app.api.responses import ok
from app.core.database import get_db
from app.core.money import D
from app.schemas import serializers as S
from app.services import marketing, cart as cart_service
from app.services import coupons, loyalty
from app.services.settings_service import get_setting

router = APIRouter(prefix="/cart", tags=["cart"])


class AddItem(BaseModel):
    product_id: int
    variant_id: int | None = None
    quantity: int = Field(default=1, ge=1, le=100)
    customer_input: dict[str, str] | None = None


class UpdateItem(BaseModel):
    quantity: int = Field(ge=1, le=100)


class CouponIn(BaseModel):
    code: str = Field(min_length=2, max_length=40)


async def render(db: AsyncSession, user_id: int) -> dict:
    cart = await cart_service.get_cart(db, user_id)
    s = await cart_service.summarize(db, cart, user_id)
    acc = await loyalty.get_account(db, user_id)
    cfg = await get_setting(db, "loyalty")
    usable, value = loyalty.max_redeemable(acc.points, s.total, cfg) if cfg.get("enabled", True) else (0, D(0))
    return {
        "items": [{
            "id": l.item.id, "product_id": l.item.product_id, "variant_id": l.item.variant_id,
            "slug": l.product.slug if l.product else None,
            "title": (l.product.title if l.product else "محصول حذف‌شده") + (f" - {l.variant.title}" if l.variant else ""),
            "image_url": l.product.image_url if l.product else None, "quantity": l.item.quantity,
            "unit_price": S.money(l.quote.unit_price) if l.quote and l.available else None,
            "line_total": S.money(l.line_total), "available": l.available, "reason": l.reason,
            "allow_quantity": l.product.allow_quantity if l.product else False,
            "max_per_order": l.product.max_per_order if l.product else 1, "customer_input": l.item.customer_input,
        } for l in s.lines],
        "subtotal": S.money(s.subtotal), "discount": S.money(s.discount), "total": S.money(s.total),
        "coupon_code": s.coupon_code, "coupon_error": s.coupon_error, "has_unavailable": s.has_unavailable,
        "loyalty": {"points": acc.points, "usable_points": usable, "usable_value": S.money(value)},
        "count": sum(l.item.quantity for l in s.lines),
    }


@router.get("", summary="مشاهده سبد خرید (قیمت‌ها سمت سرور محاسبه می‌شوند)")
async def get_cart(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    data = await render(db, auth.user.id)
    await db.commit()
    return ok(data)


@router.post("/items")
async def add(body: AddItem, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await cart_service.add_item(db, auth.user.id, body.product_id, body.variant_id, body.quantity, body.customer_input)
    await marketing.bump(db, "cart_add", str(body.product_id))
    data = await render(db, auth.user.id)
    await db.commit()
    return ok(data)


@router.patch("/items/{item_id}")
async def update(item_id: int, body: UpdateItem, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await cart_service.update_item(db, auth.user.id, item_id, body.quantity)
    data = await render(db, auth.user.id)
    await db.commit()
    return ok(data)


@router.delete("/items/{item_id}")
async def remove(item_id: int, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await cart_service.remove_item(db, auth.user.id, item_id)
    data = await render(db, auth.user.id)
    await db.commit()
    return ok(data)


@router.post("/coupon", summary="اعمال کد تخفیف")
async def apply_coupon(body: CouponIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    cart = await cart_service.get_cart(db, auth.user.id)
    s = await cart_service.summarize(db, cart, auth.user.id)
    c = await coupons.find(db, body.code)
    lines = [coupons.Line(l.product.id, l.product.category_id, l.line_total) for l in s.lines if l.available]
    await coupons.evaluate(db, c, auth.user.id, lines, s.subtotal)  # raises with a clear reason
    cart.coupon_code = c.code
    data = await render(db, auth.user.id)
    await db.commit()
    return ok(data)


@router.delete("/coupon")
async def remove_coupon(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    cart = await cart_service.get_cart(db, auth.user.id)
    cart.coupon_code = None
    data = await render(db, auth.user.id)
    await db.commit()
    return ok(data)
