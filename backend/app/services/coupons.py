from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ValidationFailed
from app.core.money import fa_toman
from app.core.money import D, ZERO, toman
from app.models import Coupon, CouponUsage
from app.services.common import utcnow


@dataclass
class Line:
    product_id: int
    category_id: int | None
    line_total: Decimal


def normalize_code(code: str) -> str:
    return code.strip().upper()


async def find(db: AsyncSession, code: str, lock: bool = False) -> Coupon | None:
    stmt = select(Coupon).where(Coupon.code == normalize_code(code))
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(stmt)).scalar_one_or_none()


async def evaluate(db: AsyncSession, coupon: Coupon | None, user_id: int, lines: list[Line], subtotal: Decimal) -> Decimal:
    def fail(msg):
        raise ValidationFailed(msg, code="coupon_invalid")

    if coupon is None or not coupon.is_active:
        fail("کد تخفیف معتبر نیست.")
    now = utcnow()
    if coupon.starts_at and now < coupon.starts_at:
        fail("زمان استفاده از این کد تخفیف هنوز فرا نرسیده است.")
    if coupon.ends_at and now > coupon.ends_at:
        fail("مهلت استفاده از این کد تخفیف به پایان رسیده است.")
    if coupon.usage_limit is not None and coupon.used_count >= coupon.usage_limit:
        fail("ظرفیت استفاده از این کد تخفیف تکمیل شده است.")
    if coupon.user_ids and user_id not in coupon.user_ids:
        fail("این کد تخفیف برای حساب شما قابل استفاده نیست.")
    if coupon.per_user_limit is not None:
        used = (await db.execute(select(func.count()).select_from(CouponUsage).where(
            CouponUsage.coupon_id == coupon.id, CouponUsage.user_id == user_id,
            CouponUsage.status.in_(("reserved", "consumed"))))).scalar_one()
        if used >= coupon.per_user_limit:
            fail("شما قبلاً از این کد تخفیف استفاده کرده‌اید.")
    if coupon.min_order_amount and subtotal < D(coupon.min_order_amount):
        fail(f"حداقل مبلغ سفارش برای این کد {fa_toman(coupon.min_order_amount)} است.")
    eligible = ZERO
    for ln in lines:
        if coupon.product_ids and ln.product_id not in coupon.product_ids:
            continue
        if coupon.category_ids and ln.category_id not in coupon.category_ids:
            continue
        eligible += ln.line_total
    if eligible <= 0:
        fail("این کد تخفیف برای محصولات سبد شما قابل استفاده نیست.")
    if coupon.type == "percent":
        discount = eligible * D(coupon.value) / 100
        if coupon.max_discount:
            discount = min(discount, D(coupon.max_discount))
    else:
        discount = min(D(coupon.value), eligible)
    return toman(discount)


async def reserve(db: AsyncSession, coupon_code: str, user_id: int, order_id: int, lines: list[Line], subtotal: Decimal) -> tuple[Coupon, Decimal]:
    """Lock coupon row and re-validate so concurrent orders cannot exceed usage limits."""
    coupon = await find(db, coupon_code, lock=True)
    discount = await evaluate(db, coupon, user_id, lines, subtotal)
    coupon.used_count += 1
    db.add(CouponUsage(coupon_id=coupon.id, user_id=user_id, order_id=order_id, discount_amount=discount, status="reserved"))
    await db.flush()
    return coupon, discount


async def release(db: AsyncSession, order_id: int) -> None:
    usage = (await db.execute(select(CouponUsage).where(CouponUsage.order_id == order_id).with_for_update())).scalar_one_or_none()
    if usage and usage.status == "reserved":
        coupon = (await db.execute(select(Coupon).where(Coupon.id == usage.coupon_id).with_for_update())).scalar_one()
        coupon.used_count = max(coupon.used_count - 1, 0)
        usage.status = "released"


async def consume(db: AsyncSession, order_id: int) -> None:
    usage = (await db.execute(select(CouponUsage).where(CouponUsage.order_id == order_id))).scalar_one_or_none()
    if usage and usage.status == "reserved":
        usage.status = "consumed"
