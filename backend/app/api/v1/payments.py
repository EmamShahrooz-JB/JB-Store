from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, current_auth
from app.api.responses import ok
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import AppError, NotFound
from app.models import Order, Payment
from app.payments.registry import all_gateways
from app.schemas import serializers as S
from app.services import payments as payment_service

router = APIRouter(prefix="/payments", tags=["payments"])


@router.get("/gateways", summary="درگاه‌های فعال")
async def gateways():
    return ok([{"code": g.code, "title": g.title, "enabled": g.enabled} for g in all_gateways()])


@router.get("/callback/{gateway}", include_in_schema=True, summary="بازگشت از درگاه (تأیید فقط با Verify سمت سرور)")
async def callback(gateway: str, Authority: str = Query(default="", max_length=64), Status: str | None = Query(default=None, max_length=10),
                   db: AsyncSession = Depends(get_db)):
    site = settings.SITE_URL.rstrip("/")
    try:
        payment = await payment_service.handle_callback(db, gateway, Authority, Status)
    except NotFound:
        return RedirectResponse(f"{site}/payment/result?status=not_found", status_code=303)
    except AppError:
        return RedirectResponse(f"{site}/payment/result?status=error", status_code=303)
    # "Status" is informational only (never trusted for money); it lets the UI tell "cancelled by you" from "declined".
    hint = "&gw=cancelled" if (Status or "").upper() == "NOK" else ""
    return RedirectResponse(f"{site}/payment/result?id={payment.public_id}{hint}", status_code=303)


@router.get("/{public_id}", summary="وضعیت پرداخت")
async def get_payment(public_id: uuid.UUID, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    p = (await db.execute(select(Payment).where(Payment.public_id == public_id, Payment.user_id == auth.user.id))).scalar_one_or_none()
    if not p:
        raise NotFound("پرداخت یافت نشد.")
    number = (await db.execute(select(Order.number).where(Order.id == p.order_id))).scalar_one_or_none() if p.order_id else None
    return ok(S.payment(p, number))
