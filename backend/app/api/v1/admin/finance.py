from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, require_perm
from app.api.responses import ok, page_meta
from app.api.v1.admin.common import log
from app.core.database import get_db
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.models import Affiliate, AffiliatePayout, Coupon, GiftCard, GiftCardRedemption, User
from app.schemas import serializers as S
from app.services import affiliates, giftcards, ledger, reports
from app.services.coupons import normalize_code

router = APIRouter()


@router.get("/finance/reports/{kind}", summary="گزارش‌های مالی (JSON / CSV / Excel)")
async def finance_report(kind: str, auth: Auth = Depends(require_perm("finance.view")), db: AsyncSession = Depends(get_db),
                         start: datetime | None = None, end: datetime | None = None,
                         format: str = Query("json", pattern="^(json|csv|xlsx)$"), request: Request = None):
    if kind not in reports.REPORTS:
        raise NotFound("گزارش یافت نشد.")
    headers, rows = await reports.finance_report(db, kind, start, end)
    if format == "json":
        return ok({"headers": headers, "rows": [[reports._cell(c) for c in r] for r in rows[:1000]], "total_rows": len(rows)})
    await log(db, request, auth, "finance.export", "report", kind, None, {"format": format, "rows": len(rows)})
    await db.commit()
    if format == "csv":
        return Response(reports.to_csv(headers, rows), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="jbstore-{kind}.csv"'})
    return Response(reports.to_xlsx(headers, rows), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="jbstore-{kind}.xlsx"'})


@router.get("/finance/ledger-summary", summary="خلاصه دفتر کل (حساب‌ها)")
async def ledger_summary(auth: Auth = Depends(require_perm("finance.view")), db: AsyncSession = Depends(get_db)):
    from app.models import LedgerEntry
    grp = (func.split_part(LedgerEntry.account, ":", 1) + ":" + func.split_part(LedgerEntry.account, ":", 2)).label("grp")
    rows = (await db.execute(select(grp, func.sum(LedgerEntry.debit), func.sum(LedgerEntry.credit)).group_by(grp).order_by(grp))).all()
    return ok({"accounts": [{"account": a, "debit": S.money(d), "credit": S.money(c), "balance": S.money(c - d)} for a, d, c in rows],
               "trial_balance": S.money(await ledger.trial_balance(db))})


# ------------------------------------------------------------------ coupons
class CouponIn(BaseModel):
    code: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z0-9_\-]+$")
    type: str = Field(pattern="^(percent|fixed)$")
    value: Decimal = Field(gt=0)
    max_discount: Decimal | None = Field(default=None, gt=0)
    min_order_amount: Decimal | None = Field(default=None, ge=0)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    usage_limit: int | None = Field(default=None, ge=1)
    per_user_limit: int | None = Field(default=1, ge=1)
    product_ids: list[int] | None = None
    category_ids: list[int] | None = None
    user_ids: list[int] | None = None
    is_active: bool = True
    is_public: bool = False
    description: str | None = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def check(self):
        if self.type == "percent" and self.value > 100:
            raise ValueError("درصد تخفیف نمی‌تواند بیش از ۱۰۰ باشد")
        if self.starts_at and self.ends_at and self.ends_at <= self.starts_at:
            raise ValueError("تاریخ پایان باید بعد از تاریخ شروع باشد")
        return self


@router.get("/coupons")
async def list_coupons(auth: Auth = Depends(require_perm("coupons.manage")), db: AsyncSession = Depends(get_db),
                       page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200)):
    total = (await db.execute(select(func.count()).select_from(Coupon))).scalar_one()
    rows = (await db.execute(select(Coupon).order_by(Coupon.id.desc()).offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return ok([S.coupon(c) for c in rows], page_meta(page, page_size, total))


@router.post("/coupons")
async def create_coupon(body: CouponIn, request: Request, auth: Auth = Depends(require_perm("coupons.manage")), db: AsyncSession = Depends(get_db)):
    c = Coupon(**body.model_dump(exclude={"code"}), code=normalize_code(body.code))
    db.add(c)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise Conflict("این کد تخفیف قبلاً ثبت شده است.") from exc
    await log(db, request, auth, "coupon.create", "coupon", c.id, None, body.model_dump(mode="json"))
    await db.commit()
    return ok(S.coupon(c))


@router.put("/coupons/{cid}")
async def update_coupon(cid: int, body: CouponIn, request: Request, auth: Auth = Depends(require_perm("coupons.manage")), db: AsyncSession = Depends(get_db)):
    c = await db.get(Coupon, cid)
    if not c:
        raise NotFound("کوپن یافت نشد.")
    before = S.coupon(c)
    for k, v in body.model_dump(exclude={"code"}).items():
        setattr(c, k, v)
    c.code = normalize_code(body.code)
    if c.usage_limit is not None and c.usage_limit < c.used_count:
        raise ValidationFailed("سقف استفاده نمی‌تواند کمتر از تعداد استفاده‌شده باشد.")
    await log(db, request, auth, "coupon.update", "coupon", cid, before, body.model_dump(mode="json"))
    await db.commit()
    return ok(S.coupon(c))


@router.post("/coupons/{cid}/deactivate")
async def deactivate_coupon(cid: int, request: Request, auth: Auth = Depends(require_perm("coupons.manage")), db: AsyncSession = Depends(get_db)):
    c = await db.get(Coupon, cid)
    if not c:
        raise NotFound("کوپن یافت نشد.")
    c.is_active = False
    await log(db, request, auth, "coupon.deactivate", "coupon", cid)
    await db.commit()
    return ok()


# ------------------------------------------------------------------ gift cards
class GiftCardIn(BaseModel):
    amount: Decimal = Field(gt=0, le=1_000_000_000, decimal_places=0)
    count: int = Field(default=1, ge=1, le=200)
    expires_at: datetime | None = None
    max_redemptions: int = Field(default=1, ge=1, le=10000)
    note: str | None = Field(default=None, max_length=200)


@router.get("/giftcards")
async def list_giftcards(auth: Auth = Depends(require_perm("coupons.manage")), db: AsyncSession = Depends(get_db),
                         page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200)):
    total = (await db.execute(select(func.count()).select_from(GiftCard))).scalar_one()
    rows = (await db.execute(select(GiftCard).order_by(GiftCard.id.desc()).offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return ok([{"id": g.id, "hint": f"****-{g.code_hint}", "amount": S.money(g.amount), "expires_at": S.dt(g.expires_at),
                "max_redemptions": g.max_redemptions, "redemptions_count": g.redemptions_count, "is_active": g.is_active,
                "note": g.note, "created_at": S.dt(g.created_at)} for g in rows], page_meta(page, page_size, total))


@router.post("/giftcards", summary="ایجاد گیفت کارت (کد فقط یک‌بار نمایش داده می‌شود)")
async def create_giftcards(body: GiftCardIn, request: Request, auth: Auth = Depends(require_perm("coupons.manage", "finance.manage")),
                           db: AsyncSession = Depends(get_db)):
    codes = []
    for _ in range(body.count):
        card, code = await giftcards.create(db, body.amount, expires_at=body.expires_at, max_redemptions=body.max_redemptions,
                                            note=body.note, created_by=auth.user.id)
        codes.append({"id": card.id, "code": code})
    await log(db, request, auth, "giftcard.create", "giftcard", ",".join(str(c["id"]) for c in codes), None,
              {"amount": str(body.amount), "count": body.count})
    await db.commit()
    return ok({"cards": codes, "warning": "این کدها دیگر قابل مشاهده نیستند؛ آن‌ها را در جای امن ذخیره کنید."})


@router.post("/giftcards/{gid}/toggle")
async def toggle_giftcard(gid: int, request: Request, auth: Auth = Depends(require_perm("coupons.manage")), db: AsyncSession = Depends(get_db)):
    g = await db.get(GiftCard, gid)
    if not g:
        raise NotFound("گیفت کارت یافت نشد.")
    g.is_active = not g.is_active
    await log(db, request, auth, "giftcard.toggle", "giftcard", gid, None, {"is_active": g.is_active})
    await db.commit()
    return ok({"is_active": g.is_active})


@router.get("/giftcards/{gid}/redemptions", summary="گزارش استفاده گیفت کارت")
async def giftcard_usage(gid: int, auth: Auth = Depends(require_perm("coupons.manage")), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(GiftCardRedemption, User.phone).join(User, User.id == GiftCardRedemption.user_id)
                             .where(GiftCardRedemption.gift_card_id == gid))).all()
    return ok([{"user_id": r.user_id, "phone": phone, "amount": S.money(r.amount), "at": S.dt(r.created_at)} for r, phone in rows])


# ------------------------------------------------------------------ affiliates
@router.get("/affiliates")
async def list_affiliates(auth: Auth = Depends(require_perm("affiliates.manage")), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Affiliate, User.phone).join(User, User.id == Affiliate.user_id).order_by(Affiliate.id.desc()).limit(500))).all()
    return ok([{"id": a.id, "user_id": a.user_id, "phone": phone, "code": a.code, "commission_percent": str(a.commission_percent),
                "status": a.status, "clicks": a.clicks, "stats": await affiliates.stats(db, a)} for a, phone in rows])


class AffiliateUpdate(BaseModel):
    commission_percent: Decimal = Field(ge=0, le=50)
    status: str = Field(pattern="^(active|suspended)$")


@router.put("/affiliates/{aid}")
async def update_affiliate(aid: int, body: AffiliateUpdate, request: Request, auth: Auth = Depends(require_perm("affiliates.manage")),
                           db: AsyncSession = Depends(get_db)):
    a = await db.get(Affiliate, aid)
    if not a:
        raise NotFound("همکار یافت نشد.")
    before = {"commission_percent": str(a.commission_percent), "status": a.status}
    a.commission_percent, a.status = body.commission_percent, body.status
    await log(db, request, auth, "affiliate.update", "affiliate", aid, before, body.model_dump(mode="json"))
    await db.commit()
    return ok()


@router.get("/affiliate-payouts")
async def payouts(auth: Auth = Depends(require_perm("affiliates.manage")), db: AsyncSession = Depends(get_db), status: str | None = None):
    stmt = (select(AffiliatePayout, Affiliate.code, User.phone).join(Affiliate, Affiliate.id == AffiliatePayout.affiliate_id)
            .join(User, User.id == Affiliate.user_id).order_by(AffiliatePayout.id.desc()).limit(500))
    if status:
        stmt = stmt.where(AffiliatePayout.status == status)
    rows = (await db.execute(stmt)).all()
    return ok([{"id": p.id, "affiliate_id": p.affiliate_id, "affiliate_code": code, "phone": phone, "amount": S.money(p.amount),
                "iban": p.iban, "status": p.status, "note": p.note, "created_at": S.dt(p.created_at), "processed_at": S.dt(p.processed_at)}
               for p, code, phone in rows])


class PayoutDecision(BaseModel):
    approve: bool
    note: str | None = Field(default=None, max_length=300)


@router.post("/affiliate-payouts/{pid}", summary="تأیید (پس از واریز بانکی) یا رد درخواست تسویه")
async def decide_payout(pid: int, body: PayoutDecision, request: Request, auth: Auth = Depends(require_perm("finance.manage")),
                        db: AsyncSession = Depends(get_db)):
    p = await affiliates.settle_payout(db, pid, body.approve, auth.user.id, body.note)
    await log(db, request, auth, "affiliate.payout", "affiliate_payout", pid, None, {"approve": body.approve, "amount": str(p.amount)})
    await db.commit()
    return ok({"status": p.status})
