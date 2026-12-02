from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, require_any_perm, require_perm
from app.api.responses import ok, page_meta
from app.api.v1.admin.common import log
from app.core.database import get_db
from app.core.errors import Conflict, NotFound
from app.models import Order, OrderEvent, Payment, PaymentEvent, Refund, User
from app.schemas import serializers as S
from app.services import fulfillment, jobs, orders as order_service, reports

router = APIRouter()


@router.get("/orders")
async def list_orders(auth: Auth = Depends(require_perm("orders.view")), db: AsyncSession = Depends(get_db),
                      q: str | None = Query(default=None, max_length=40), status: str | None = None, user_id: int | None = None,
                      channel: str | None = None, sort: str = Query("newest", pattern="^(newest|oldest|total_desc)$"),
                      page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    stmt = select(Order, User.phone).join(User, User.id == Order.user_id)
    if q:
        stmt = stmt.where(or_(Order.number.ilike(f"%{q.strip()}%"), User.phone.ilike(f"%{q.strip()}%")))
    if status:
        stmt = stmt.where(Order.status == status)
    if user_id:
        stmt = stmt.where(Order.user_id == user_id)
    if channel:
        stmt = stmt.where(Order.channel == channel)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    order_by = {"newest": Order.id.desc(), "oldest": Order.id.asc(), "total_desc": Order.total.desc()}[sort]
    rows = (await db.execute(stmt.order_by(order_by).offset((page - 1) * page_size).limit(page_size))).all()
    return ok([{**S.order(o, with_items=False), "user_id": o.user_id, "user_phone": phone, "item_count": len(o.items)} for o, phone in rows],
              page_meta(page, page_size, total))


ORDER_EXPORT_HEADERS = ["شماره", "تاریخ ثبت", "تاریخ پرداخت", "وضعیت", "کانال", "موبایل", "جمع", "تخفیف", "تخفیف امتیاز", "مبلغ نهایی",
                        "بهای تمام‌شده (تومان)", "روش پرداخت", "کد تخفیف"]


@router.get("/orders-export", summary="خروجی سفارش‌ها (CSV / Excel) با همان فیلترهای فهرست")
async def export_orders(request: Request, auth: Auth = Depends(require_any_perm("orders.manage", "finance.view")), db: AsyncSession = Depends(get_db),
                        q: str | None = Query(default=None, max_length=40), status: str | None = None, channel: str | None = None,
                        start: datetime | None = None, end: datetime | None = None,
                        format: str = Query("xlsx", pattern="^(csv|xlsx)$")):
    stmt = select(Order, User.phone).join(User, User.id == Order.user_id)
    if q:
        stmt = stmt.where(or_(Order.number.ilike(f"%{q.strip()}%"), User.phone.ilike(f"%{q.strip()}%")))
    if status:
        stmt = stmt.where(Order.status == status)
    if channel:
        stmt = stmt.where(Order.channel == channel)
    if start:
        stmt = stmt.where(Order.created_at >= start)
    if end:
        stmt = stmt.where(Order.created_at < end)
    rows = (await db.execute(stmt.order_by(Order.id.desc()).limit(50000))).all()
    data = [[o.number, o.created_at, o.paid_at, order_service.STATUS_FA.get(o.status, o.status),
             o.channel, phone, o.subtotal, o.discount_total, o.loyalty_discount, o.total, o.cost_total_toman, o.payment_method, o.coupon_code]
            for o, phone in rows]
    await log(db, request, auth, "orders.export", "report", "orders", None, {"format": format, "rows": len(data)})
    await db.commit()
    if format == "csv":
        return Response(reports.to_csv(ORDER_EXPORT_HEADERS, data), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": 'attachment; filename="jbstore-orders.csv"'})
    return Response(reports.to_xlsx(ORDER_EXPORT_HEADERS, data), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="jbstore-orders.xlsx"'})


@router.get("/orders/{number}")
async def order_detail(number: str, auth: Auth = Depends(require_perm("orders.view")), db: AsyncSession = Depends(get_db)):
    o = (await db.execute(select(Order).where(Order.number == number))).scalar_one_or_none()
    if not o:
        raise NotFound("سفارش یافت نشد.")
    user = await db.get(User, o.user_id)
    events = (await db.execute(select(OrderEvent).where(OrderEvent.order_id == o.id).order_by(OrderEvent.id))).scalars().all()
    pays = (await db.execute(select(Payment).where(Payment.order_id == o.id).order_by(Payment.id))).scalars().all()
    refunds = (await db.execute(select(Refund).where(Refund.order_id == o.id))).scalars().all()
    d = S.order(o)
    d.update({
        "id": o.id, "user": {"id": user.id, "phone": user.phone, "full_name": user.full_name},
        "admin_note": o.admin_note, "last_error": o.last_error, "fulfillment_attempts": o.fulfillment_attempts,
        "cost_total_toman": S.money(o.cost_total_toman), "exchange_rates_snapshot": o.exchange_rates_snapshot,
        "allowed_transitions": sorted(order_service.TRANSITIONS.get(o.status, set())),
        "items": [{**S.order_item(i), "fulfillment_type": i.fulfillment_type, "provider_external_id": i.provider_external_id,
                   "provider_order_id": i.provider_order_id, "provider_status": i.provider_status, "provider_response": i.provider_response,
                   "unit_cost": str(i.unit_cost) if i.unit_cost is not None else None, "cost_currency": i.cost_currency,
                   "exchange_rate": str(i.exchange_rate) if i.exchange_rate is not None else None, "last_error": i.last_error} for i in o.items],
        "events": [{"from": e.from_status, "to": e.to_status, "actor_type": e.actor_type, "actor_id": e.actor_id, "note": e.note,
                    "data": e.data, "at": S.dt(e.created_at)} for e in events],
        "payments": [S.payment(p) for p in pays],
        "refunds": [{"amount": S.money(r.amount), "method": r.method, "status": r.status, "reason": r.reason, "at": S.dt(r.created_at)} for r in refunds],
    })
    return ok(d)


class StatusIn(BaseModel):
    status: str
    note: str = Field(min_length=3, max_length=500)


# Admins may only perform these manual transitions; money-moving ones go through dedicated endpoints.
ADMIN_ALLOWED = {("processing", "failed"), ("submitted_to_provider", "failed"), ("submitted_to_provider", "processing"),
                 ("failed", "processing"), ("pending_payment", "cancelled")}


@router.post("/orders/{number}/status", summary="تغییر وضعیت مجاز سفارش")
async def change_status(number: str, body: StatusIn, request: Request, auth: Auth = Depends(require_perm("orders.manage")),
                        db: AsyncSession = Depends(get_db)):
    o = (await db.execute(select(Order).where(Order.number == number).with_for_update())).scalar_one_or_none()
    if not o:
        raise NotFound("سفارش یافت نشد.")
    before = o.status
    if (o.status, body.status) not in ADMIN_ALLOWED:
        raise Conflict("این تغییر وضعیت از این مسیر مجاز نیست (برای بازپرداخت/تحویل از عملیات اختصاصی استفاده کنید).", code="invalid_transition")
    if body.status == "cancelled":
        await order_service.cancel(db, o, actor_type="admin", actor_id=auth.user.id, note=body.note)
    else:
        await order_service.transition(db, o, body.status, actor_type="admin", actor_id=auth.user.id, note=body.note)
        if body.status == "processing":
            await jobs.enqueue(db, "fulfill_order", {"order_id": o.id}, unique_key=f"fulfill:{o.id}")
    await log(db, request, auth, "order.status", "order", number, {"status": before}, {"status": o.status, "note": body.note})
    await db.commit()
    return ok({"status": o.status})


class NoteIn(BaseModel):
    note: str = Field(max_length=2000)


@router.post("/orders/{number}/note")
async def note(number: str, body: NoteIn, request: Request, auth: Auth = Depends(require_perm("orders.manage")), db: AsyncSession = Depends(get_db)):
    o = (await db.execute(select(Order).where(Order.number == number))).scalar_one_or_none()
    if not o:
        raise NotFound("سفارش یافت نشد.")
    o.admin_note = body.note
    await order_service.add_event(db, o, "admin", "ثبت یادداشت مدیریتی", actor_id=auth.user.id)
    await log(db, request, auth, "order.note", "order", number, None, {"note": body.note})
    await db.commit()
    return ok()


@router.post("/orders/{number}/retry", summary="تلاش مجدد ارسال به تأمین‌کننده")
async def retry(number: str, request: Request, auth: Auth = Depends(require_perm("orders.manage")), db: AsyncSession = Depends(get_db)):
    o = (await db.execute(select(Order).where(Order.number == number).with_for_update())).scalar_one_or_none()
    if not o:
        raise NotFound("سفارش یافت نشد.")
    if o.status not in ("failed", "processing", "submitted_to_provider"):
        raise Conflict("این سفارش قابل تلاش مجدد نیست.")
    if o.status == "failed":
        await order_service.transition(db, o, "processing", actor_type="admin", actor_id=auth.user.id, note="تلاش مجدد توسط مدیر")
    for i in o.items:
        if i.status == "failed":
            i.status, i.last_error = "pending", None
    o.fulfillment_attempts = 0
    await jobs.enqueue(db, "fulfill_order", {"order_id": o.id}, unique_key=f"fulfill:{o.id}")
    await log(db, request, auth, "order.retry", "order", number)
    await db.commit()
    return ok({"status": o.status})


class RefundIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post("/orders/{number}/refund", summary="بازپرداخت کامل به کیف پول")
async def refund(number: str, body: RefundIn, request: Request, auth: Auth = Depends(require_perm("finance.manage")),
                 db: AsyncSession = Depends(get_db)):
    o = (await db.execute(select(Order).where(Order.number == number).with_for_update())).scalar_one_or_none()
    if not o:
        raise NotFound("سفارش یافت نشد.")
    before = o.status
    await order_service.refund_to_wallet(db, o, reason=body.reason, actor_type="admin", actor_id=auth.user.id)
    await log(db, request, auth, "order.refund", "order", number, {"status": before}, {"status": o.status, "amount": str(o.total)})
    await db.commit()
    return ok({"status": o.status})


class DeliverIn(BaseModel):
    item_id: int
    delivery: str = Field(min_length=1, max_length=5000)


@router.post("/orders/{number}/deliver", summary="تحویل دستی آیتم سفارش")
async def deliver(number: str, body: DeliverIn, request: Request, auth: Auth = Depends(require_perm("orders.manage")),
                  db: AsyncSession = Depends(get_db)):
    o = (await db.execute(select(Order).where(Order.number == number).with_for_update())).scalar_one_or_none()
    if not o:
        raise NotFound("سفارش یافت نشد.")
    try:
        await fulfillment.deliver_manually(db, o, body.item_id, body.delivery, auth.user.id)
    except ValueError as exc:
        raise NotFound("آیتم یافت نشد.") from exc
    await log(db, request, auth, "order.deliver", "order", number, None, {"item_id": body.item_id})
    await db.commit()
    return ok({"status": o.status})
