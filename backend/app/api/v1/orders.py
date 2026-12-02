from __future__ import annotations

from decimal import Decimal

from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, client_ip, current_auth
from app.api.responses import ok, page_meta
from app.core.database import get_db
from app.core.errors import NotFound, ValidationFailed
from app.core.ratelimit import hit
from app.models import Order, OrderEvent, User
from app.schemas import serializers as S
from app.services import orders as order_service
from app.services import payments as payment_service

router = APIRouter(prefix="/orders", tags=["orders"])


class CheckoutIn(BaseModel):
    use_points: int = Field(default=0, ge=0, le=10_000_000)
    expected_total: Decimal | None = Field(default=None, ge=0, description="مبلغی که کاربر دیده؛ در صورت تغییر قیمت خطای 409 برمی‌گردد")
    customer_note: str | None = Field(default=None, max_length=500)


class PayIn(BaseModel):
    method: str = Field(pattern="^(wallet|zarinpal)$")


@router.post("", summary="ثبت سفارش از سبد خرید (Idempotency-Key الزامی)")
async def checkout(body: CheckoutIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db),
                   idempotency_key: str = Header(alias="Idempotency-Key", min_length=8, max_length=80)):
    await hit(f"checkout:{auth.user.id}", 10, 60)
    order = await order_service.checkout(db, auth.user, idempotency_key=idempotency_key, channel=auth.channel,
                                         use_points=body.use_points, expected_total=body.expected_total,
                                         customer_note=body.customer_note)
    await db.commit()
    return ok(S.order(order))


# Customer-facing order tabs → underlying statuses.
ORDER_GROUPS: dict[str, tuple[str, ...]] = {
    "pending": ("pending_payment",),
    "processing": ("paid", "processing", "submitted_to_provider"),
    "completed": ("completed",),
    "cancelled": ("cancelled", "failed"),
    "refunds": ("refund_pending", "refunded"),
}


@router.get("/counts", summary="تعداد سفارش‌های کاربر در هر تب")
async def order_counts(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    rows = dict((await db.execute(select(Order.status, func.count()).where(Order.user_id == auth.user.id).group_by(Order.status))).all())
    out = {g: sum(rows.get(s, 0) for s in sts) for g, sts in ORDER_GROUPS.items()}
    out["all"] = sum(rows.values())
    return ok(out)


@router.get("")
async def list_orders(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db),
                      status: str | None = None, group: str | None = Query(default=None, pattern="^(pending|processing|completed|cancelled|refunds)$"),
                      page: int = Query(1, ge=1), page_size: int = Query(10, ge=1, le=50)):
    stmt = select(Order).where(Order.user_id == auth.user.id)
    if status:
        stmt = stmt.where(Order.status == status)
    if group:
        stmt = stmt.where(Order.status.in_(ORDER_GROUPS[group]))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(Order.id.desc()).offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return ok([S.order(o) for o in rows], page_meta(page, page_size, total))


@router.get("/track", summary="پیگیری عمومی سفارش با شماره سفارش و ۴ رقم آخر موبایل")
async def track(request: Request, number: str = Query(max_length=24), phone_tail: str = Query(min_length=4, max_length=4),
                db: AsyncSession = Depends(get_db)):
    await hit(f"track:{client_ip(request)}", 20, 600, strict=True)
    row = (await db.execute(select(Order, User.phone).join(User, User.id == Order.user_id).where(Order.number == number.strip().upper()))).first()
    if not row or not row[1] or not row[1].endswith(phone_tail):
        raise NotFound("سفارشی با این مشخصات یافت نشد.")
    o = row[0]
    return ok({"number": o.number, "status": o.status, "status_label": order_service.STATUS_FA[o.status],
               "created_at": S.dt(o.created_at), "completed_at": S.dt(o.completed_at)})


@router.get("/{number}")
async def get_order(number: str, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    o = await order_service.get_user_order(db, auth.user.id, number)
    events = (await db.execute(select(OrderEvent).where(OrderEvent.order_id == o.id, OrderEvent.to_status.is_not(None))
                               .order_by(OrderEvent.id))).scalars().all()
    d = S.order(o)
    d["timeline"] = [{"status": e.to_status, "label": order_service.STATUS_FA.get(e.to_status), "at": S.dt(e.created_at)} for e in events]
    return ok(d)


@router.post("/{number}/pay", summary="پرداخت سفارش با کیف پول یا درگاه")
async def pay(number: str, body: PayIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await hit(f"pay:{auth.user.id}", 10, 60)
    if body.method == "wallet":
        order = await order_service.pay_with_wallet(db, auth.user, number)
        await db.commit()
        return ok({"method": "wallet", "order": S.order(order)})
    payment, url = await payment_service.start_order_payment(db, auth.user, number, body.method, channel=auth.channel)
    return ok({"method": body.method, "payment_id": str(payment.public_id), "redirect_url": url})


@router.post("/{number}/cancel")
async def cancel(number: str, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    o = await order_service.get_user_order(db, auth.user.id, number, lock=True)
    await order_service.cancel(db, o, actor_type="user", actor_id=auth.user.id, note="لغو توسط مشتری")
    await db.commit()
    return ok(S.order(o))
