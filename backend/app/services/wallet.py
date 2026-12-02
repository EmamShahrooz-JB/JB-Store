"""Wallet operations. Concurrency-safe: the wallet row is locked (SELECT ... FOR UPDATE) for every mutation,
every mutation writes an immutable wallet_transaction + balanced ledger journal, and idempotency keys are unique."""
from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Conflict, ValidationFailed
from app.core.money import D, toman
from app.models import Wallet, WalletTransaction
from app.services import ledger


async def ensure_wallet(db: AsyncSession, user_id: int) -> None:
    await db.execute(insert(Wallet).values(user_id=user_id, balance=0).on_conflict_do_nothing(index_elements=["user_id"]))


async def get_wallet(db: AsyncSession, user_id: int) -> Wallet:
    await ensure_wallet(db, user_id)
    return (await db.execute(select(Wallet).where(Wallet.user_id == user_id))).scalar_one()


async def lock_wallet(db: AsyncSession, user_id: int) -> Wallet:
    await ensure_wallet(db, user_id)
    return (await db.execute(
        select(Wallet).where(Wallet.user_id == user_id).with_for_update().execution_options(populate_existing=True)
    )).scalar_one()


async def _existing(db: AsyncSession, idem_key: str) -> WalletTransaction | None:
    return (await db.execute(select(WalletTransaction).where(WalletTransaction.idempotency_key == idem_key))).scalar_one_or_none()


async def _apply(db: AsyncSession, *, user_id: int, amount, direction: str, tx_type: str, description: str,
                 idem_key: str, counter_account: str, reference_type: str | None, reference_id,
                 created_by: int | None, payment_id: int | None, order_id: int | None) -> WalletTransaction:
    amount = toman(amount)
    if amount <= 0:
        raise ValidationFailed("مبلغ باید بزرگ‌تر از صفر باشد.")
    wallet = await lock_wallet(db, user_id)
    prior = await _existing(db, idem_key)
    if prior is not None:
        return prior  # idempotent replay — no second financial effect
    if wallet.is_frozen and direction == "debit":
        raise Conflict("کیف پول شما مسدود است.", code="wallet_frozen")
    new_balance = D(wallet.balance) + amount if direction == "credit" else D(wallet.balance) - amount
    if new_balance < 0:
        raise Conflict("موجودی کیف پول کافی نیست.", code="insufficient_balance",
                       details={"balance": str(wallet.balance), "required": str(amount)})
    wallet.balance = new_balance
    tx = WalletTransaction(wallet_id=wallet.id, type=tx_type, direction=direction, amount=amount,
                           balance_after=new_balance, reference_type=reference_type,
                           reference_id=str(reference_id) if reference_id is not None else None,
                           description=description[:300], idempotency_key=idem_key, created_by=created_by)
    db.add(tx)
    await db.flush()
    wallet_acc = ledger.wallet_account(user_id)
    lines = ([(counter_account, amount, Decimal(0)), (wallet_acc, Decimal(0), amount)] if direction == "credit"
             else [(wallet_acc, amount, Decimal(0)), (counter_account, Decimal(0), amount)])
    await ledger.post_journal(db, lines, description, wallet_transaction_id=tx.id, payment_id=payment_id, order_id=order_id)
    return tx


async def credit(db: AsyncSession, user_id: int, amount, *, tx_type: str, description: str, idem_key: str,
                 counter_account: str, reference_type: str | None = None, reference_id=None,
                 created_by: int | None = None, payment_id: int | None = None, order_id: int | None = None) -> WalletTransaction:
    return await _apply(db, user_id=user_id, amount=amount, direction="credit", tx_type=tx_type, description=description,
                        idem_key=idem_key, counter_account=counter_account, reference_type=reference_type,
                        reference_id=reference_id, created_by=created_by, payment_id=payment_id, order_id=order_id)


async def debit(db: AsyncSession, user_id: int, amount, *, tx_type: str, description: str, idem_key: str,
                counter_account: str, reference_type: str | None = None, reference_id=None,
                created_by: int | None = None, payment_id: int | None = None, order_id: int | None = None) -> WalletTransaction:
    return await _apply(db, user_id=user_id, amount=amount, direction="debit", tx_type=tx_type, description=description,
                        idem_key=idem_key, counter_account=counter_account, reference_type=reference_type,
                        reference_id=reference_id, created_by=created_by, payment_id=payment_id, order_id=order_id)
