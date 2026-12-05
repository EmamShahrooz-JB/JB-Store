"""Payment orchestration. Rules:
* the amount always comes from the order / validated top-up request, never from the browser;
* success is decided ONLY by the gateway's server-to-server verify call;
* the payment row is locked during verification so duplicate callbacks are no-ops;
* each financial effect has a unique idempotency key."""
from __future__ import annotations

import logging
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.money import fa_toman
from app.core.errors import AppError, Conflict, FeatureDisabled, NotFound, ValidationFailed
from app.core.money import D, ZERO, toman
from app.models import Order, Payment, PaymentEvent, User, WebhookEvent
from app.payments.base import GatewayError, GatewayUnavailable
from app.payments.registry import get_gateway
from app.services import ledger, orders, wallet
from app.services.common import utcnow
from app.services.notifications import notify
from app.services.settings_service import get_setting

logger = logging.getLogger("payments")


def _gateway(code: str):
    gw = get_gateway(code)
    if gw is None:
        raise ValidationFailed("درگاه پرداخت نامعتبر است.")
    if not gw.enabled:
        raise FeatureDisabled("درگاه پرداخت آنلاین در حال حاضر فعال نیست (اطلاعات درگاه تنظیم نشده است).", code="gateway_disabled")
    return gw


def callback_url(code: str) -> str:
    return f"{settings.callback_base}/api/v1/payments/callback/{code}"


def _event(db, payment: Payment, type_: str, data: dict | None = None) -> None:
    db.add(PaymentEvent(payment_id=payment.id, type=type_, data=data))


async def _start(db: AsyncSession, user: User, *, purpose: str, amount: Decimal, gateway_code: str, channel: str,
                 order: Order | None, description: str) -> Payment:
    gw = _gateway(gateway_code)
    payment = Payment(user_id=user.id, purpose=purpose, order_id=order.id if order else None, gateway=gw.code,
                      amount=toman(amount), status="initiated", channel=channel,
                      expires_at=utcnow() + timedelta(minutes=settings.PAYMENT_EXPIRE_MINUTES))
    db.add(payment)
    await db.flush()
    _event(db, payment, "created", {"amount": str(payment.amount)})
    await db.commit()  # persist intent before calling the gateway
    try:
        init = await gw.request(payment.amount, description, callback_url(gw.code), mobile=user.phone,
                                order_ref=order.number if order else str(payment.public_id))
    except (GatewayError, GatewayUnavailable) as exc:
        payment.status, payment.failure_reason = "failed", str(exc)[:500]
        _event(db, payment, "request_failed", {"error": str(exc)[:300]})
        await db.commit()
        raise AppError("اتصال به درگاه پرداخت ناموفق بود. لطفاً دوباره تلاش کنید.", code="gateway_error", status_code=502) from exc
    payment.authority, payment.status = init.authority, "pending"
    payment.gateway_response = init.raw
    _event(db, payment, "redirect", {"authority": init.authority})
    await db.commit()
    payment._redirect_url = init.redirect_url  # type: ignore[attr-defined]
    return payment


async def start_order_payment(db: AsyncSession, user: User, number: str, gateway_code: str, channel: str = "web") -> tuple[Payment, str]:
    from app.services.site import ensure_open
    await ensure_open(db, user)
    order = await orders.get_user_order(db, user.id, number)
    if order.status != "pending_payment":
        raise Conflict("این سفارش قابل پرداخت نیست.", code="order_not_payable")
    if order.expires_at and order.expires_at < utcnow():
        raise Conflict("مهلت پرداخت این سفارش به پایان رسیده است.", code="order_expired")
    p = await _start(db, user, purpose="order", amount=order.total, gateway_code=gateway_code, channel=channel,
                     order=order, description=f"پرداخت سفارش {order.number} - JB Store")
    return p, p._redirect_url  # type: ignore[attr-defined]


async def start_topup(db: AsyncSession, user: User, amount, gateway_code: str, channel: str = "web") -> tuple[Payment, str]:
    from app.services.site import ensure_open
    await ensure_open(db, user)
    cfg = await get_setting(db, "wallet")
    amount = toman(amount)
    if amount < D(cfg["min_topup_toman"]) or amount > D(cfg["max_topup_toman"]):
        raise ValidationFailed(f"مبلغ شارژ باید بین {int(D(cfg['min_topup_toman'])):,} و {fa_toman(D(cfg['max_topup_toman']))} باشد.")
    p = await _start(db, user, purpose="wallet_topup", amount=amount, gateway_code=gateway_code, channel=channel,
                     order=None, description="شارژ کیف پول JB Store")
    return p, p._redirect_url  # type: ignore[attr-defined]


async def _apply_success(db: AsyncSession, payment: Payment, ref_id: str | None, card_pan: str | None, raw: dict) -> None:
    payment.status, payment.ref_id, payment.card_pan = "succeeded", ref_id, card_pan
    payment.verified_at, payment.gateway_response = utcnow(), raw
    _event(db, payment, "verified", {"ref_id": ref_id})
    gw_acc = ledger.gateway_account(payment.gateway)
    if payment.purpose == "wallet_topup":
        await wallet.credit(db, payment.user_id, payment.amount, tx_type="topup", description="شارژ کیف پول از درگاه",
                            idem_key=f"payment:{payment.id}", counter_account=gw_acc, reference_type="payment",
                            reference_id=str(payment.public_id), payment_id=payment.id)
        await notify(db, payment.user_id, "wallet_topup", "شارژ کیف پول",
                     f"کیف پول شما به مبلغ {fa_toman(payment.amount)} شارژ شد. کد پیگیری: {ref_id}", "/account/wallet")
        return
    order = await orders.lock_order(db, payment.order_id)
    if order.status == "pending_payment" and D(order.total) == D(payment.amount):
        await ledger.post_journal(db, [(gw_acc, payment.amount, ZERO), (ledger.ORDERS_PENDING, ZERO, payment.amount)],
                                  f"دریافت وجه سفارش {order.number}", payment_id=payment.id, order_id=order.id)
        await orders.mark_paid(db, order, payment)
    else:
        # order already paid / cancelled / amount mismatch: money is never lost — credit wallet
        await wallet.credit(db, payment.user_id, payment.amount, tx_type="overpayment",
                            description=f"بازگشت وجه پرداخت مازاد سفارش {order.number}", idem_key=f"payment:{payment.id}",
                            counter_account=gw_acc, reference_type="payment", reference_id=str(payment.public_id),
                            payment_id=payment.id, order_id=order.id)
        await orders.add_event(db, order, "payment", "پرداخت مازاد به کیف پول منتقل شد", data={"payment": str(payment.public_id)})
        await notify(db, payment.user_id, "wallet_topup", "انتقال وجه به کیف پول",
                     f"مبلغ {fa_toman(payment.amount)} بابت پرداخت سفارش {order.number} به کیف پول شما منتقل شد.", "/account/wallet")


async def verify_payment(db: AsyncSession, payment: Payment) -> Payment:
    """Caller must hold a row lock on `payment`."""
    if payment.status in ("succeeded", "failed", "expired"):
        return payment
    if not payment.authority:
        return payment
    gw = get_gateway(payment.gateway)
    if gw is None or not gw.enabled:
        return payment
    try:
        result = await gw.verify(payment.authority, payment.amount)
    except GatewayUnavailable as exc:
        _event(db, payment, "verify_unavailable", {"error": str(exc)[:200]})
        return payment  # unknown outcome — reconciliation job retries
    if result.success:
        await _apply_success(db, payment, result.ref_id, result.card_pan, result.raw)
    else:
        payment.status, payment.failure_reason, payment.gateway_response = "failed", result.message, result.raw
        _event(db, payment, "verify_failed", {"code": result.code})
        if payment.purpose == "order":
            await notify(db, payment.user_id, "payment_failed", "پرداخت ناموفق",
                         "پرداخت شما تأیید نشد. در صورت کسر وجه، مبلغ ظرف ۷۲ ساعت توسط بانک بازگردانده می‌شود.", None,
                         channels=("inapp", "telegram", "bale", "email"))
    return payment


async def handle_callback(db: AsyncSession, gateway_code: str, authority: str, status_param: str | None) -> Payment:
    if not authority or len(authority) > 64:
        raise NotFound("تراکنش یافت نشد.")
    await db.execute(insert(WebhookEvent).values(source=f"callback:{gateway_code}", event_key=f"{authority}:{status_param}",
                                                 payload={"authority": authority, "status": status_param}, status="received")
                     .on_conflict_do_nothing(constraint="uq_webhook_source_key"))
    payment = (await db.execute(select(Payment).where(Payment.gateway == gateway_code, Payment.authority == authority)
                                .with_for_update().execution_options(populate_existing=True))).scalar_one_or_none()
    if payment is None:
        await db.commit()
        raise NotFound("تراکنش یافت نشد.")
    _event(db, payment, "callback", {"status_param": status_param})
    # The browser "Status" is informational only — verification is always server-to-server.
    await verify_payment(db, payment)
    await db.commit()
    return payment


async def reconcile_pending(db: AsyncSession) -> int:
    """Verify stale pending payments (user closed the browser after paying) and expire dead ones."""
    cutoff = utcnow() - timedelta(minutes=3)
    ids = (await db.execute(select(Payment.id).where(Payment.status.in_(("initiated", "pending")),
                                                     Payment.created_at < cutoff).limit(50))).scalars().all()
    for pid in ids:
        payment = (await db.execute(select(Payment).where(Payment.id == pid).with_for_update(skip_locked=True)
                                    .execution_options(populate_existing=True))).scalar_one_or_none()
        if payment is None:
            continue
        await verify_payment(db, payment)
        if payment.status in ("initiated", "pending") and payment.expires_at and payment.expires_at < utcnow() - timedelta(minutes=30):
            payment.status, payment.failure_reason = "expired", "پرداخت در مهلت مقرر تأیید نشد"
            _event(db, payment, "expired")
        await db.commit()
    return len(ids)
