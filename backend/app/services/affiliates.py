from __future__ import annotations

from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import hmac_hash, random_code
from app.core.money import fa_toman, plain
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.core.money import D, ZERO, toman
from app.core.ratelimit import hit
from app.models import Affiliate, AffiliateClick, AffiliateCommission, AffiliatePayout, User
from app.services import ledger
from app.services.settings_service import get_setting

IBAN_PREFIX = "IR"


async def join(db: AsyncSession, user: User) -> Affiliate:
    existing = (await db.execute(select(Affiliate).where(Affiliate.user_id == user.id))).scalar_one_or_none()
    if existing:
        return existing
    cfg = await get_setting(db, "affiliate")
    if not cfg.get("enabled", True):
        raise ValidationFailed("سیستم همکاری در فروش فعال نیست.")
    aff = Affiliate(user_id=user.id, code=random_code(8), commission_percent=D(cfg.get("default_commission_percent", "5")))
    db.add(aff)
    await db.flush()
    return aff


async def track_click(db: AsyncSession, code: str, ip: str, landing: str | None) -> bool:
    aff = (await db.execute(select(Affiliate).where(Affiliate.code == code.strip().upper(), Affiliate.status == "active"))).scalar_one_or_none()
    if not aff:
        return False
    ip_hash = hmac_hash(f"aff-ip:{ip}")
    try:
        await hit(f"affclick:{aff.id}:{ip_hash}", 1, 3600)  # dedupe one click per IP per hour
    except Exception:  # noqa: BLE001
        return True
    db.add(AffiliateClick(affiliate_id=aff.id, ip_hash=ip_hash, landing=(landing or "")[:300] or None))
    aff.clicks += 1
    return True


async def stats(db: AsyncSession, aff: Affiliate) -> dict:
    sums = dict((await db.execute(select(AffiliateCommission.status, func.coalesce(func.sum(AffiliateCommission.amount), 0))
                                  .where(AffiliateCommission.affiliate_id == aff.id).group_by(AffiliateCommission.status))).all())
    count = (await db.execute(select(func.count()).select_from(AffiliateCommission).where(AffiliateCommission.affiliate_id == aff.id))).scalar_one()
    payouts = dict((await db.execute(select(AffiliatePayout.status, func.coalesce(func.sum(AffiliatePayout.amount), 0))
                                     .where(AffiliatePayout.affiliate_id == aff.id).group_by(AffiliatePayout.status))).all())
    requested = D(payouts.get("requested", 0))
    earned = D(sums.get("approved", 0)) + D(sums.get("paid", 0))
    available = earned - requested - D(payouts.get("paid", 0))
    return {"orders": count, "approved": plain(D(sums.get("approved", 0))), "paid": plain(D(sums.get("paid", 0))),
            "reversed": plain(D(sums.get("reversed", 0))), "pending_payout": str(requested), "paid_out": plain(D(payouts.get("paid", 0))), "available": plain(max(available, ZERO))}


async def request_payout(db: AsyncSession, user: User, amount, iban: str) -> AffiliatePayout:
    aff = (await db.execute(select(Affiliate).where(Affiliate.user_id == user.id).with_for_update())).scalar_one_or_none()
    if not aff:
        raise NotFound("شما عضو همکاری در فروش نیستید.")
    iban = iban.replace(" ", "").upper()
    if not (iban.startswith(IBAN_PREFIX) and len(iban) == 26 and iban[2:].isdigit()):
        raise ValidationFailed("شماره شبا معتبر نیست (IR + ۲۴ رقم).")
    cfg = await get_setting(db, "affiliate")
    amount = toman(amount)
    if amount < D(cfg.get("min_payout_toman", "0")):
        raise ValidationFailed(f"حداقل مبلغ تسویه {fa_toman(D(cfg['min_payout_toman']))} است.")
    s = await stats(db, aff)
    if amount > D(s["available"]):
        raise Conflict("مبلغ درخواستی بیشتر از موجودی قابل تسویه است.", code="insufficient_commission")
    p = AffiliatePayout(affiliate_id=aff.id, amount=amount, iban=iban, status="requested")
    db.add(p)
    await db.flush()
    return p


async def settle_payout(db: AsyncSession, payout_id: int, approve: bool, admin_id: int, note: str | None) -> AffiliatePayout:
    from app.services.common import utcnow
    p = (await db.execute(select(AffiliatePayout).where(AffiliatePayout.id == payout_id).with_for_update())).scalar_one_or_none()
    if not p or p.status != "requested":
        raise Conflict("درخواست تسویه قابل پردازش نیست.")
    p.status, p.processed_by, p.processed_at, p.note = ("paid" if approve else "rejected"), admin_id, utcnow(), note
    if approve:
        remaining = D(p.amount)
        comms = (await db.execute(select(AffiliateCommission).where(AffiliateCommission.affiliate_id == p.affiliate_id,
                                                                    AffiliateCommission.status == "approved")
                                  .order_by(AffiliateCommission.id).with_for_update())).scalars().all()
        for c in comms:
            if remaining <= 0:
                break
            if D(c.amount) <= remaining:
                c.status, c.payout_id = "paid", p.id
                remaining -= D(c.amount)
        await ledger.post_journal(db, [(f"liability:affiliate:{p.affiliate_id}", p.amount, ZERO), ("asset:bank", ZERO, p.amount)],
                                  f"تسویه همکار #{p.affiliate_id}")
    await db.flush()
    return p
