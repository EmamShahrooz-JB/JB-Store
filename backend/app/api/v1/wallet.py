from __future__ import annotations

import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, current_auth
from app.api.responses import ok, page_meta
from app.core.database import get_db
from app.core.errors import NotFound
from app.core.ratelimit import hit
from app.models import WalletTransaction
from app.schemas import serializers as S
from app.services import giftcards
from app.services import payments as payment_service
from app.services import wallet as wallet_service

router = APIRouter(prefix="/wallet", tags=["wallet"])


class TopupIn(BaseModel):
    amount: Decimal = Field(gt=0, le=1_000_000_000, decimal_places=0)
    gateway: str = Field(default="zarinpal", pattern="^zarinpal$")


class GiftIn(BaseModel):
    code: str = Field(min_length=8, max_length=32)


@router.get("")
async def get_wallet(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    w = await wallet_service.get_wallet(db, auth.user.id)
    await db.commit()
    return ok(S.wallet(w))


@router.get("/transactions")
async def transactions(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db),
                       page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), type: str | None = None):
    w = await wallet_service.get_wallet(db, auth.user.id)
    stmt = select(WalletTransaction).where(WalletTransaction.wallet_id == w.id)
    if type:
        stmt = stmt.where(WalletTransaction.type == type)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(WalletTransaction.id.desc()).offset((page - 1) * page_size).limit(page_size))).scalars().all()
    await db.commit()
    return ok([S.wallet_tx(t) for t in rows], page_meta(page, page_size, total))


@router.get("/transactions/{public_id}")
async def transaction(public_id: uuid.UUID, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    w = await wallet_service.get_wallet(db, auth.user.id)
    t = (await db.execute(select(WalletTransaction).where(WalletTransaction.public_id == public_id, WalletTransaction.wallet_id == w.id))).scalar_one_or_none()
    if not t:
        raise NotFound("تراکنش یافت نشد.")
    return ok(S.wallet_tx(t))


@router.post("/topup", summary="شارژ کیف پول از درگاه")
async def topup(body: TopupIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    await hit(f"topup:{auth.user.id}", 10, 600)
    payment, url = await payment_service.start_topup(db, auth.user, body.amount, body.gateway, channel=auth.channel)
    return ok({"payment_id": str(payment.public_id), "redirect_url": url})


@router.post("/redeem-giftcard", summary="شارژ کیف پول با گیفت کارت")
async def redeem(body: GiftIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    red = await giftcards.redeem(db, auth.user.id, body.code)
    w = await wallet_service.get_wallet(db, auth.user.id)
    await db.commit()
    return ok({"amount": S.money(red.amount), "wallet": S.wallet(w)})
