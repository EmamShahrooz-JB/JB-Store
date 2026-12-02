"""Double-entry ledger. Every financial effect is a balanced journal (sum debits == sum credits)."""
from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.money import D, ZERO
from app.models import LedgerEntry

# chart of accounts
GATEWAY = "asset:gateway:{code}"
ORDERS_PENDING = "liability:orders_pending"  # money received for undelivered orders
REVENUE = "revenue:sales"
REFUNDS = "revenue:refunds"  # contra-revenue
GIFTCARDS = "expense:giftcards"
ADJUSTMENTS = "equity:adjustments"
AFFILIATE_EXPENSE = "expense:affiliate"


def wallet_account(user_id: int) -> str:
    return f"liability:wallet:{user_id}"


def gateway_account(code: str) -> str:
    return GATEWAY.format(code=code)


async def post_journal(db: AsyncSession, lines: list[tuple[str, Decimal, Decimal]], memo: str, *,
                       wallet_transaction_id: int | None = None, payment_id: int | None = None,
                       order_id: int | None = None) -> uuid.UUID:
    total_d = sum((D(d) for _, d, _ in lines), ZERO)
    total_c = sum((D(c) for _, _, c in lines), ZERO)
    if total_d != total_c or total_d <= 0:
        raise ValueError(f"unbalanced journal: debit={total_d} credit={total_c}")
    group = uuid.uuid4()
    for account, debit, credit in lines:
        db.add(LedgerEntry(txn_group=group, account=account, debit=D(debit), credit=D(credit), memo=memo[:300],
                           wallet_transaction_id=wallet_transaction_id, payment_id=payment_id, order_id=order_id))
    await db.flush()
    return group


async def account_balance(db: AsyncSession, account: str) -> Decimal:
    """credit - debit (natural balance for liabilities/revenue)."""
    row = (await db.execute(
        select(func.coalesce(func.sum(LedgerEntry.credit), 0) - func.coalesce(func.sum(LedgerEntry.debit), 0))
        .where(LedgerEntry.account == account)
    )).scalar_one()
    return D(row)


async def trial_balance(db: AsyncSession) -> Decimal:
    row = (await db.execute(select(func.coalesce(func.sum(LedgerEntry.debit), 0) - func.coalesce(func.sum(LedgerEntry.credit), 0)))).scalar_one()
    return D(row)
