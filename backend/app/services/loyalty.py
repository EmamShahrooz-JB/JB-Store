from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ValidationFailed
from app.core.money import D, ZERO, toman
from app.models import LoyaltyAccount, LoyaltyTransaction
from app.services.settings_service import get_setting


async def get_account(db: AsyncSession, user_id: int, lock: bool = False) -> LoyaltyAccount:
    await db.execute(insert(LoyaltyAccount).values(user_id=user_id).on_conflict_do_nothing(index_elements=["user_id"]))
    stmt = select(LoyaltyAccount).where(LoyaltyAccount.user_id == user_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(stmt)).scalar_one()


def tier_for(lifetime: int, cfg: dict) -> dict:
    tiers = sorted(cfg.get("tiers") or [], key=lambda t: t["min_points"])
    current = tiers[0] if tiers else {"code": "normal", "name": "عادی", "min_points": 0, "multiplier": "1"}
    for t in tiers:
        if lifetime >= t["min_points"]:
            current = t
    return current


async def _record(db, account: LoyaltyAccount, points: int, reason: str, idem: str, order_id=None, description=None) -> bool:
    exists = (await db.execute(select(LoyaltyTransaction.id).where(LoyaltyTransaction.idempotency_key == idem))).scalar_one_or_none()
    if exists:
        return False
    db.add(LoyaltyTransaction(account_id=account.id, points=points, reason=reason, order_id=order_id,
                              description=description, idempotency_key=idem))
    account.points += points
    return True


def max_redeemable(points: int, order_amount: Decimal, cfg: dict) -> tuple[int, Decimal]:
    value = D(cfg.get("point_value_toman", "100"))
    if value <= 0 or points < int(cfg.get("min_redeem_points", 0)):
        return 0, ZERO
    cap = order_amount * D(cfg.get("max_redeem_percent", "30")) / 100
    usable = min(points, int(cap / value))
    return usable, toman(usable * value)


async def redeem_for_order(db: AsyncSession, user_id: int, order_id: int, requested_points: int, order_amount: Decimal) -> tuple[int, Decimal]:
    cfg = await get_setting(db, "loyalty")
    if not cfg.get("enabled", True):
        raise ValidationFailed("باشگاه مشتریان فعال نیست.")
    account = await get_account(db, user_id, lock=True)
    usable, _ = max_redeemable(account.points, order_amount, cfg)
    points = min(requested_points, usable)
    if points <= 0:
        return 0, ZERO
    discount = toman(points * D(cfg.get("point_value_toman", "100")))
    await _record(db, account, -points, "redeem", f"redeem:{order_id}", order_id, "استفاده از امتیاز در سفارش")
    return points, discount


async def reverse_redeem(db: AsyncSession, user_id: int, order_id: int, points: int) -> None:
    if points <= 0:
        return
    account = await get_account(db, user_id, lock=True)
    await _record(db, account, points, "redeem_reversal", f"redeem-reversal:{order_id}", order_id, "بازگشت امتیاز سفارش لغوشده")


async def award_for_order(db: AsyncSession, user_id: int, order_id: int, paid_amount: Decimal) -> int:
    cfg = await get_setting(db, "loyalty")
    if not cfg.get("enabled", True):
        return 0
    account = await get_account(db, user_id, lock=True)
    tier = tier_for(account.lifetime_points, cfg)
    base = int(D(paid_amount) / 10000) * int(cfg.get("points_per_10000_toman", 1))
    points = int(base * D(str(tier.get("multiplier", "1"))))
    if points <= 0:
        return 0
    if await _record(db, account, points, "purchase", f"purchase:{order_id}", order_id, "امتیاز خرید"):
        account.lifetime_points += points
        account.tier = tier_for(account.lifetime_points, cfg)["code"]
    return points


async def revoke_award(db: AsyncSession, user_id: int, order_id: int) -> None:
    awarded = (await db.execute(select(LoyaltyTransaction.points).where(
        LoyaltyTransaction.idempotency_key == f"purchase:{order_id}"))).scalar_one_or_none()
    if not awarded:
        return
    account = await get_account(db, user_id, lock=True)
    take = min(awarded, account.points)
    if take > 0:
        await _record(db, account, -take, "purchase_reversal", f"purchase-reversal:{order_id}", order_id, "کسر امتیاز سفارش مسترد شده")


async def admin_grant(db: AsyncSession, user_id: int, points: int, reason: str, idem: str) -> None:
    account = await get_account(db, user_id, lock=True)
    if account.points + points < 0:
        raise ValidationFailed("امتیاز کاربر کافی نیست.")
    if await _record(db, account, points, "campaign" if points > 0 else "admin", idem, None, reason) and points > 0:
        cfg = await get_setting(db, "loyalty")
        account.lifetime_points += points
        account.tier = tier_for(account.lifetime_points, cfg)["code"]
