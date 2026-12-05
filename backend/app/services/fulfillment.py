"""Fulfillment: submits paid orders to suppliers, polls status, stores encrypted deliveries, handles failures."""
from __future__ import annotations

import logging

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import decrypt, encrypt
from app.models import Order, OrderItem, Provider, User
from app.providers.base import ProviderDisabled, ProviderError, ProviderOrderResult, ProviderUnavailable
from app.providers.registry import get_provider
from app.services import jobs, orders
from app.services.common import utcnow
from app.services.notifications import notify
from app.services.settings_service import get_setting

logger = logging.getLogger("fulfillment")
POLL_DELAY = 60


def reference_for(order: Order, item: OrderItem) -> str:
    return f"{order.number}-{item.id}"


async def _provider_for(db: AsyncSession, item: OrderItem):
    if not item.provider_id:
        raise ProviderError("محصول به تأمین‌کننده متصل نیست")
    prov_row = await db.get(Provider, item.provider_id)
    if not prov_row or not prov_row.is_active:
        raise ProviderDisabled("تأمین‌کننده غیرفعال است")
    impl = get_provider(prov_row.code)
    if impl is None or not impl.enabled:
        raise ProviderDisabled(f"تأمین‌کننده {prov_row.code} پیکربندی نشده است")
    return impl


def _apply_result(item: OrderItem, res: ProviderOrderResult) -> None:
    item.provider_order_id = res.external_order_id or item.provider_order_id
    item.provider_status = res.status
    item.provider_response = res.raw
    if res.status == "completed":
        item.status, item.delivered_at = "delivered", utcnow()
        if res.delivery:
            item.delivery_enc = encrypt(res.delivery)
    elif res.status == "failed":
        item.status, item.last_error = "failed", (res.error or "سفارش توسط تأمین‌کننده رد شد")[:500]
    else:
        item.status = "submitted"


async def _settle(db: AsyncSession, order: Order) -> None:
    """Decide the order state from its items."""
    items = order.items
    if items and all(i.status == "delivered" for i in items):
        if order.status in ("processing", "submitted_to_provider"):
            await orders.complete(db, order)
        return
    if any(i.status == "failed" for i in items):
        await _fail(db, order, next(i.last_error for i in items if i.status == "failed") or "خطای تأمین‌کننده")
        return
    if any(i.status == "submitted" for i in items) and order.status == "processing":
        await orders.transition(db, order, "submitted_to_provider", actor_type="provider")
    if any(i.status == "submitted" for i in items):
        await jobs.enqueue(db, "check_provider_order", {"order_id": order.id}, delay_seconds=POLL_DELAY,
                           unique_key=f"poll:{order.id}")


async def _fail(db: AsyncSession, order: Order, reason: str) -> None:
    if order.status not in ("processing", "submitted_to_provider"):
        return
    order.last_error = reason[:500]
    await orders.transition(db, order, "failed", actor_type="provider", note=reason[:300])
    await notify(db, order.user_id, "order_failed", "خطا در پردازش سفارش",
                 f"متأسفانه پردازش سفارش {order.number} با خطا مواجه شد.", f"/account/orders/{order.number}")
    cfg = await get_setting(db, "orders")
    if cfg.get("auto_refund_on_failure", True):
        await orders.refund_to_wallet(db, order, reason=f"بازپرداخت خودکار: {reason[:200]}", actor_type="system")


async def process_order(db: AsyncSession, order_id: int) -> None:
    order = await orders.lock_order(db, order_id)
    if order.status == "paid":
        await orders.transition(db, order, "processing", actor_type="system", note="شروع پردازش")
        await notify(db, order.user_id, "order_processing", "سفارش در حال پردازش",
                     f"سفارش {order.number} در حال پردازش است.", f"/account/orders/{order.number}", channels=("inapp", "email"))
    if order.status not in ("processing", "submitted_to_provider"):
        return
    order.fulfillment_attempts += 1
    cfg = await get_setting(db, "orders")
    max_attempts = int(cfg.get("max_fulfillment_attempts", 6))
    retry_needed = False
    manual_pending = False
    for item in order.items:
        if item.status in ("delivered", "failed", "submitted"):
            continue
        if item.fulfillment_type != "provider":
            manual_pending = True
            continue
        ref = reference_for(order, item)
        try:
            impl = await _provider_for(db, item)
            res = None
            if item.provider_reference:  # previous attempt may have reached the supplier — avoid double purchase
                res = await impl.find_order_by_reference(ref)
            if res is None:
                item.provider_reference = ref
                await db.flush()
                await db.commit()  # persist the "attempted" marker before the external side effect
                order = await orders.lock_order(db, order_id)
                item = next(i for i in order.items if i.provider_reference == ref)
                res = await impl.place_order(item.provider_external_id or "", item.quantity, ref, item.customer_input)
            _apply_result(item, res)
        except ProviderUnavailable as exc:  # includes ProviderDisabled
            item.last_error = str(exc)[:500]
            retry_needed = True
        except ProviderError as exc:
            item.status, item.last_error = "failed", str(exc)[:500]
            item.provider_response = exc.raw or None
    if retry_needed:
        if order.fulfillment_attempts >= max_attempts:
            await _fail(db, order, "عدم دسترسی به تأمین‌کننده پس از چند تلاش")
            return
        await orders.add_event(db, order, "system", f"تلاش مجدد ارسال به تأمین‌کننده (تلاش {order.fulfillment_attempts})")
        await db.flush()
        raise jobs.RetryLater(jobs.backoff(order.fulfillment_attempts), "provider unavailable")
    if manual_pending and not any(i.status == "failed" for i in order.items):
        await _notify_staff_manual(db, order)
    await _settle(db, order)


async def poll_order(db: AsyncSession, order_id: int) -> None:
    order = await orders.lock_order(db, order_id)
    if order.status != "submitted_to_provider":
        return
    for item in order.items:
        if item.status != "submitted" or not item.provider_order_id:
            continue
        try:
            impl = await _provider_for(db, item)
            _apply_result(item, await impl.get_order(item.provider_order_id))
        except ProviderUnavailable:
            continue
        except ProviderError as exc:
            item.last_error = str(exc)[:500]
    await db.flush()
    await _settle(db, order)


async def deliver_manually(db: AsyncSession, order: Order, item_id: int, delivery_text: str, admin_id: int) -> None:
    item = next((i for i in order.items if i.id == item_id), None)
    if item is None:
        raise ValueError("item not found")
    if order.status not in ("processing", "submitted_to_provider", "failed"):
        from app.core.errors import Conflict
        raise Conflict("در این وضعیت امکان تحویل دستی نیست.")
    if order.status == "failed":
        await orders.transition(db, order, "processing", actor_type="admin", actor_id=admin_id, note="تحویل دستی")
    item.delivery_enc = encrypt(delivery_text)
    item.status, item.delivered_at, item.last_error = "delivered", utcnow(), None
    await orders.add_event(db, order, "admin", f"تحویل دستی آیتم {item.title}", actor_id=admin_id)
    await db.flush()
    await _settle(db, order)


def delivery_for(item: OrderItem) -> str | None:
    if not item.delivery_enc:
        return None
    try:
        return decrypt(item.delivery_enc)
    except ValueError:
        return None


async def _notify_staff_manual(db: AsyncSession, order: Order) -> None:
    from sqlalchemy import select
    staff = (await db.execute(select(User.id).where(User.is_staff.is_(True), User.status == "active"))).scalars().all()
    for uid in staff:
        await notify(db, uid, "admin_manual_order", "سفارش نیازمند تحویل دستی",
                     f"سفارش {order.number} شامل محصول با تحویل دستی است.", None, channels=("inapp", "telegram", "bale", "email"))
