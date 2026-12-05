"""Order engine: checkout with price snapshots, controlled state machine, cancellation, refunds, completion."""
from __future__ import annotations

import logging
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.money import fa_toman
from app.core.errors import AppError, Conflict, NotFound, ValidationFailed
from app.core.money import D, ZERO, toman
from app.models import (
    Affiliate, AffiliateCommission, Order, OrderEvent, OrderItem, Payment, Product, ProductVariant, Refund, User,
)
from app.services import cart as cart_service
from app.services import coupons, jobs, ledger, loyalty, pricing, wallet
from app.services.common import new_order_number, utcnow
from app.services.notifications import notify
from app.services.settings_service import get_setting

logger = logging.getLogger("orders")

TRANSITIONS: dict[str, set[str]] = {
    "pending_payment": {"paid", "cancelled"},
    "paid": {"processing", "refund_pending"},
    "processing": {"submitted_to_provider", "completed", "failed", "refund_pending"},
    "submitted_to_provider": {"completed", "failed", "processing"},
    "failed": {"processing", "refund_pending"},
    "completed": {"refund_pending"},
    "refund_pending": {"refunded"},
    "cancelled": set(),
    "refunded": set(),
}
STATUS_FA = {
    "pending_payment": "در انتظار پرداخت", "paid": "پرداخت‌شده", "processing": "در حال پردازش",
    "submitted_to_provider": "ارسال‌شده به تأمین‌کننده", "completed": "تکمیل‌شده", "failed": "ناموفق",
    "cancelled": "لغوشده", "refund_pending": "در انتظار بازپرداخت", "refunded": "بازپرداخت‌شده",
}


async def transition(db: AsyncSession, order: Order, to: str, *, actor_type: str, actor_id: int | None = None,
                     note: str | None = None, data: dict | None = None) -> None:
    if to not in TRANSITIONS.get(order.status, set()):
        raise Conflict(f"تغییر وضعیت از «{STATUS_FA.get(order.status)}» به «{STATUS_FA.get(to)}» مجاز نیست.",
                       code="invalid_transition")
    now = utcnow()
    db.add(OrderEvent(order_id=order.id, from_status=order.status, to_status=to, actor_type=actor_type,
                      actor_id=actor_id, note=note, data=data))
    order.status = to
    if to == "paid":
        order.paid_at = now
    elif to == "completed":
        order.completed_at = now
    elif to == "cancelled":
        order.cancelled_at = now
    if to in ("cancelled", "submitted_to_provider", "refund_pending"):
        await notify(db, order.user_id, "order_status", "تغییر وضعیت سفارش",
                     f"وضعیت سفارش {order.number}: {STATUS_FA.get(to, to)}", f"/account/orders/{order.number}", channels=("email",))
    await db.flush()


async def add_event(db: AsyncSession, order: Order, actor_type: str, note: str, actor_id=None, data=None) -> None:
    db.add(OrderEvent(order_id=order.id, actor_type=actor_type, actor_id=actor_id, note=note, data=data))


async def lock_order(db: AsyncSession, order_id: int) -> Order:
    order = (await db.execute(select(Order).where(Order.id == order_id).with_for_update()
                              .execution_options(populate_existing=True))).scalar_one_or_none()
    if not order:
        raise NotFound("سفارش یافت نشد.")
    return order


async def get_user_order(db: AsyncSession, user_id: int, number: str, lock: bool = False) -> Order:
    stmt = select(Order).where(Order.number == number, Order.user_id == user_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    order = (await db.execute(stmt)).scalar_one_or_none()
    if not order:
        raise NotFound("سفارش یافت نشد.")
    return order


# ---------------------------------------------------------------- checkout
async def checkout(db: AsyncSession, user: User, *, idempotency_key: str, channel: str = "web",
                   use_points: int = 0, expected_total: Decimal | None = None, customer_note: str | None = None) -> Order:
    if not idempotency_key or len(idempotency_key) > 80:
        raise ValidationFailed("کلید یکتایی درخواست (Idempotency-Key) الزامی است.")
    existing = (await db.execute(select(Order).where(Order.user_id == user.id, Order.idempotency_key == idempotency_key))).scalar_one_or_none()
    if existing:
        return existing
    from app.services.site import ensure_open
    await ensure_open(db, user)

    cart = await cart_service.get_cart(db, user.id)
    if not cart.items:
        raise ValidationFailed("سبد خرید خالی است.", code="cart_empty")
    rates, cfg = await pricing.pricing_context(db)

    # lock product (and variant) rows in a stable order to reserve stock safely and avoid deadlocks
    product_ids = sorted({i.product_id for i in cart.items})
    products = {p.id: p for p in (await db.execute(
        select(Product).where(Product.id.in_(product_ids)).order_by(Product.id).with_for_update(of=Product)
        .execution_options(populate_existing=True))).unique().scalars().all()}
    variant_ids = sorted({i.variant_id for i in cart.items if i.variant_id})
    variants = {v.id: v for v in (await db.execute(
        select(ProductVariant).where(ProductVariant.id.in_(variant_ids)).order_by(ProductVariant.id).with_for_update()
        .execution_options(populate_existing=True))).scalars().all()} if variant_ids else {}

    items: list[tuple] = []
    subtotal = ZERO
    cost_total = ZERO
    for ci in cart.items:
        p = products.get(ci.product_id)
        v = variants.get(ci.variant_id) if ci.variant_id else None
        if not cart_service.product_purchasable(p):
            raise AppError("یکی از محصولات سبد دیگر قابل خرید نیست. لطفاً سبد را بررسی کنید.", code="product_unavailable", status_code=409)
        try:
            q = pricing.quote(p, v, rates, cfg)
        except pricing.PricingUnavailable as exc:
            raise AppError(f"قیمت «{p.title}» در حال حاضر قابل محاسبه نیست.", code="price_unavailable", status_code=409) from exc
        target = v if (v and v.stock is not None) else p
        if target.stock is not None:
            if target.stock < ci.quantity:
                raise AppError(f"موجودی «{p.title}» کافی نیست.", code="out_of_stock", status_code=409,
                               details={"product_id": p.id, "available": target.stock})
            target.stock -= ci.quantity  # reservation; restored on cancel/expiry
        line_total = q.unit_price * ci.quantity
        subtotal += line_total
        cost_total += q.unit_cost_toman * ci.quantity
        items.append((ci, p, v, q, line_total))

    order = Order(number=new_order_number(), user_id=user.id, status="pending_payment", channel=channel,
                  subtotal=subtotal, discount_total=ZERO, loyalty_discount=ZERO, total=subtotal,
                  cost_total_toman=toman(cost_total), exchange_rates_snapshot={k: str(v) for k, v in rates.items()},
                  idempotency_key=idempotency_key, customer_note=(customer_note or None),
                  affiliate_id=user.referred_by_affiliate_id,
                  expires_at=utcnow() + timedelta(minutes=settings.ORDER_EXPIRE_MINUTES))
    db.add(order)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        existing = (await db.execute(select(Order).where(Order.user_id == user.id, Order.idempotency_key == idempotency_key))).scalar_one_or_none()
        if existing:
            return existing
        raise
    for ci, p, v, q, line_total in items:
        db.add(OrderItem(order_id=order.id, product_id=p.id, variant_id=v.id if v else None,
                         title=p.title + (f" - {v.title}" if v else ""), quantity=ci.quantity,
                         unit_cost=q.unit_cost, cost_currency=q.cost_currency, exchange_rate=q.exchange_rate,
                         unit_cost_toman=q.unit_cost_toman, unit_price=q.unit_price, line_total=line_total,
                         fulfillment_type=p.fulfillment_type, provider_id=p.provider_id,
                         provider_external_id=(v.provider_external_id if v and v.provider_external_id else
                                               (p.provider_product.external_id if p.provider_product else None)),
                         customer_input=ci.customer_input))
    discount = ZERO
    if cart.coupon_code:
        lines = [coupons.Line(p.id, p.category_id, lt) for _, p, _, _, lt in items]
        coupon, discount = await coupons.reserve(db, cart.coupon_code, user.id, order.id, lines, subtotal)
        order.coupon_id, order.coupon_code = coupon.id, coupon.code
    after_coupon = max(subtotal - discount, ZERO)
    points_used, loyalty_discount = (0, ZERO)
    if use_points > 0 and after_coupon > 0:
        points_used, loyalty_discount = await loyalty.redeem_for_order(db, user.id, order.id, use_points, after_coupon)
    order.discount_total = discount
    order.loyalty_discount = loyalty_discount
    order.loyalty_points_used = points_used
    order.total = max(after_coupon - loyalty_discount, ZERO)

    if expected_total is not None and toman(expected_total) != order.total:
        # scenario: price changed between view and purchase — never charge silently
        raise AppError("قیمت سفارش تغییر کرده است. لطفاً مبلغ جدید را بررسی و دوباره تأیید کنید.", code="price_changed",
                       status_code=409, details={"expected": str(expected_total), "current": str(order.total)})

    db.add(OrderEvent(order_id=order.id, to_status="pending_payment", actor_type="user", actor_id=user.id, note="ایجاد سفارش"))
    cart.items.clear()
    cart.coupon_code = None
    await db.flush()
    await db.refresh(order, ["items"])
    if order.total == 0:
        await mark_paid(db, order, payment=None, actor_type="system", note="سفارش با مبلغ صفر")
    return order


# ---------------------------------------------------------------- payment effects
async def mark_paid(db: AsyncSession, order: Order, payment: Payment | None, actor_type: str = "payment", note: str | None = None) -> None:
    await transition(db, order, "paid", actor_type=actor_type, note=note or "پرداخت تأیید شد",
                     data={"payment_id": str(payment.public_id)} if payment else None)
    order.payment_method = payment.gateway if payment else "free"
    await coupons.consume(db, order.id)
    await jobs.enqueue(db, "fulfill_order", {"order_id": order.id}, unique_key=f"fulfill:{order.id}")
    await notify(db, order.user_id, "payment_success", "پرداخت موفق",
                 f"پرداخت سفارش {order.number} به مبلغ {fa_toman(order.total)} با موفقیت انجام شد.", f"/account/orders/{order.number}")

    items = (await db.execute(select(OrderItem).where(OrderItem.order_id == order.id).order_by(OrderItem.id))).scalars().all()
    lines = [f"فاکتور خرید سفارش {order.number}"]
    lines += [f"{item.title} | تعداد: {item.quantity} | قیمت واحد: {fa_toman(item.unit_price)} | جمع: {fa_toman(item.line_total)}" for item in items]
    lines += [f"مبلغ نهایی پرداخت‌شده: {fa_toman(order.total)}"]
    await notify(db, order.user_id, "purchase_invoice", "فاکتور خرید جی‌بی استور", "\n".join(lines),
                 f"/account/orders/{order.number}", channels=("email",))


async def pay_with_wallet(db: AsyncSession, user: User, number: str) -> Order:
    from app.services.site import ensure_open
    await ensure_open(db, user)
    order = await get_user_order(db, user.id, number, lock=True)
    if order.status != "pending_payment":
        if order.status == "paid" or order.paid_at:
            return order  # idempotent
        raise Conflict("این سفارش قابل پرداخت نیست.", code="order_not_payable")
    if order.expires_at and order.expires_at < utcnow():
        raise Conflict("مهلت پرداخت این سفارش به پایان رسیده است.", code="order_expired")
    payment = Payment(user_id=user.id, purpose="order", order_id=order.id, gateway="wallet", amount=order.total,
                      status="succeeded", channel=order.channel, verified_at=utcnow())
    db.add(payment)
    await db.flush()
    await wallet.debit(db, user.id, order.total, tx_type="purchase", description=f"پرداخت سفارش {order.number}",
                       idem_key=f"order-pay:{order.id}", counter_account=ledger.ORDERS_PENDING,
                       reference_type="order", reference_id=order.number, payment_id=payment.id, order_id=order.id)
    await mark_paid(db, order, payment)
    return order


# ---------------------------------------------------------------- cancellation / expiry
async def _restore_stock(db: AsyncSession, order: Order) -> None:
    for item in order.items:
        if item.variant_id:
            res = await db.execute(update(ProductVariant).where(ProductVariant.id == item.variant_id, ProductVariant.stock.is_not(None))
                                   .values(stock=ProductVariant.stock + item.quantity))
            if res.rowcount:
                continue
        if item.product_id:
            await db.execute(update(Product).where(Product.id == item.product_id, Product.stock.is_not(None))
                             .values(stock=Product.stock + item.quantity))


async def cancel(db: AsyncSession, order: Order, *, actor_type: str, actor_id: int | None = None, note: str = "لغو سفارش") -> None:
    if order.status != "pending_payment":
        raise Conflict("فقط سفارش‌های در انتظار پرداخت قابل لغو هستند.", code="order_not_cancellable")
    await _restore_stock(db, order)
    await coupons.release(db, order.id)
    await loyalty.reverse_redeem(db, order.user_id, order.id, order.loyalty_points_used)
    await transition(db, order, "cancelled", actor_type=actor_type, actor_id=actor_id, note=note)


async def expire_stale(db: AsyncSession) -> int:
    ids = (await db.execute(select(Order.id).where(Order.status == "pending_payment", Order.expires_at < utcnow()).limit(100))).scalars().all()
    count = 0
    for oid in ids:
        order = await lock_order(db, oid)
        if order.status == "pending_payment":
            pending = (await db.execute(select(Payment.id).where(Payment.order_id == oid, Payment.status.in_(("initiated", "pending"))))).first()
            if pending:
                continue  # payment in flight — wait for reconciliation
            await cancel(db, order, actor_type="system", note="انقضای مهلت پرداخت")
            count += 1
    return count


# ---------------------------------------------------------------- refunds
async def refund_to_wallet(db: AsyncSession, order: Order, *, reason: str, actor_type: str, actor_id: int | None = None) -> Refund | None:
    """Full refund of the paid amount into the customer's wallet (atomic, idempotent per order)."""
    idem = f"refund:{order.id}"
    existing = (await db.execute(select(Refund).where(Refund.idempotency_key == idem))).scalar_one_or_none()
    if existing:
        return existing
    if order.status not in ("paid", "processing", "failed", "completed"):
        raise Conflict("این سفارش قابل بازپرداخت نیست.", code="order_not_refundable")
    was_completed = order.status == "completed"
    await transition(db, order, "refund_pending", actor_type=actor_type, actor_id=actor_id, note=reason)
    if order.total <= 0:
        await loyalty.reverse_redeem(db, order.user_id, order.id, order.loyalty_points_used)
        await transition(db, order, "refunded", actor_type=actor_type, actor_id=actor_id, note="سفارش بدون مبلغ")
        return None
    refund = Refund(order_id=order.id, amount=order.total, method="wallet", status="pending",
                    reason=reason, created_by=actor_id, idempotency_key=idem)
    db.add(refund)
    await db.flush()
    await wallet.credit(db, order.user_id, order.total, tx_type="refund", description=f"بازپرداخت سفارش {order.number}",
                        idem_key=idem, counter_account=ledger.REFUNDS if was_completed else ledger.ORDERS_PENDING,
                        reference_type="order", reference_id=order.number, created_by=actor_id, order_id=order.id)
    await loyalty.reverse_redeem(db, order.user_id, order.id, order.loyalty_points_used)
    if was_completed:
        await loyalty.revoke_award(db, order.user_id, order.id)
        await db.execute(update(AffiliateCommission).where(AffiliateCommission.order_id == order.id,
                                                           AffiliateCommission.status == "approved").values(status="reversed"))
    refund.status, refund.completed_at = "completed", utcnow()
    await transition(db, order, "refunded", actor_type=actor_type, actor_id=actor_id, note="مبلغ به کیف پول بازگشت")
    await notify(db, order.user_id, "refund", "بازپرداخت سفارش",
                 f"مبلغ {fa_toman(order.total)} بابت سفارش {order.number} به کیف پول شما بازگشت.", "/account/wallet")
    return refund


# ---------------------------------------------------------------- completion
async def complete(db: AsyncSession, order: Order, *, actor_type: str = "system", actor_id: int | None = None) -> None:
    await transition(db, order, "completed", actor_type=actor_type, actor_id=actor_id, note="تحویل کامل سفارش")
    if order.total > 0:
        await ledger.post_journal(db, [(ledger.ORDERS_PENDING, order.total, ZERO), (ledger.REVENUE, ZERO, order.total)],
                                  f"شناسایی درآمد سفارش {order.number}", order_id=order.id)
    for item in order.items:
        if item.product_id:
            await db.execute(update(Product).where(Product.id == item.product_id).values(sales_count=Product.sales_count + item.quantity))
    await loyalty.award_for_order(db, order.user_id, order.id, order.total)
    await _create_commission(db, order)
    await notify(db, order.user_id, "order_delivered", "سفارش تحویل شد",
                 f"سفارش {order.number} تکمیل شد. اطلاعات تحویل در جزئیات سفارش قابل مشاهده است.", f"/account/orders/{order.number}")


async def _create_commission(db: AsyncSession, order: Order) -> None:
    if not order.affiliate_id or order.total <= 0:
        return
    cfg = await get_setting(db, "affiliate")
    if not cfg.get("enabled", True):
        return
    aff = await db.get(Affiliate, order.affiliate_id)
    if not aff or aff.status != "active" or aff.user_id == order.user_id:
        return  # self-referral / inactive affiliate
    exists = (await db.execute(select(AffiliateCommission.id).where(AffiliateCommission.order_id == order.id))).scalar_one_or_none()
    if exists:
        return
    amount = toman(order.total * D(aff.commission_percent) / 100)
    if amount <= 0:
        return
    db.add(AffiliateCommission(affiliate_id=aff.id, order_id=order.id, amount=amount, status="approved"))
    await ledger.post_journal(db, [(ledger.AFFILIATE_EXPENSE, amount, ZERO), (f"liability:affiliate:{aff.id}", ZERO, amount)],
                              f"کمیسیون سفارش {order.number}", order_id=order.id)
