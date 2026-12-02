from __future__ import annotations

import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, permissions_of, require_perm
from app.api.responses import ok, page_meta
from app.api.v1.admin.common import log
from app.core.database import get_db
from app.core.errors import Conflict, Forbidden, NotFound
from app.models import LoyaltyAccount, Order, Role, User, UserRole, Wallet, WalletTransaction
from app.schemas import serializers as S
from app.services.settings_service import get_setting
from app.services import auth as auth_service, ledger, loyalty, reports, wallet

router = APIRouter()


@router.get("/users")
async def list_users(auth: Auth = Depends(require_perm("users.view")), db: AsyncSession = Depends(get_db),
                     q: str | None = Query(default=None, max_length=60), status: str | None = None, staff: bool | None = None,
                     page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    stmt = select(User, Wallet.balance).outerjoin(Wallet, Wallet.user_id == User.id).where(User.status != "merged")
    if q:
        stmt = stmt.where(or_(User.phone.ilike(f"%{q}%"), User.full_name.ilike(f"%{q}%"), User.email.ilike(f"%{q}%")))
    if status:
        stmt = stmt.where(User.status == status)
    if staff is not None:
        stmt = stmt.where(User.is_staff.is_(staff))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(User.id.desc()).offset((page - 1) * page_size).limit(page_size))).all()
    return ok([{**S.user(u), "wallet_balance": S.money(bal or 0)} for u, bal in rows], page_meta(page, page_size, total))


USER_EXPORT_HEADERS = ["شناسه", "موبایل", "نام", "ایمیل", "وضعیت", "کارمند", "تاریخ عضویت", "آخرین ورود", "موجودی کیف پول"]


@router.get("/users-export", summary="خروجی کاربران (CSV / Excel)")
async def export_users(request: Request, auth: Auth = Depends(require_perm("users.manage")), db: AsyncSession = Depends(get_db),
                       q: str | None = Query(default=None, max_length=60), status: str | None = None, staff: bool | None = None,
                       format: str = Query("xlsx", pattern="^(csv|xlsx)$")):
    stmt = select(User, Wallet.balance).outerjoin(Wallet, Wallet.user_id == User.id).where(User.status != "merged")
    if q:
        stmt = stmt.where(or_(User.phone.ilike(f"%{q}%"), User.full_name.ilike(f"%{q}%"), User.email.ilike(f"%{q}%")))
    if status:
        stmt = stmt.where(User.status == status)
    if staff is not None:
        stmt = stmt.where(User.is_staff.is_(staff))
    rows = (await db.execute(stmt.order_by(User.id.desc()).limit(100000))).all()
    data = [[u.id, u.phone, u.full_name, u.email, u.status, "بله" if u.is_staff else "خیر", u.created_at, u.last_login_at, bal or 0]
            for u, bal in rows]
    await log(db, request, auth, "users.export", "report", "users", None, {"format": format, "rows": len(data)})
    await db.commit()
    if format == "csv":
        return Response(reports.to_csv(USER_EXPORT_HEADERS, data), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": 'attachment; filename="jbstore-users.csv"'})
    return Response(reports.to_xlsx(USER_EXPORT_HEADERS, data), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="jbstore-users.xlsx"'})


@router.get("/users/{uid}")
async def user_detail(uid: int, auth: Auth = Depends(require_perm("users.view")), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, uid)
    if not u:
        raise NotFound("کاربر یافت نشد.")
    w = await wallet.get_wallet(db, uid)
    acc = await loyalty.get_account(db, uid)
    tiers = (await get_setting(db, "loyalty")).get("tiers") or []
    tier_name = next((t.get("name") for t in tiers if t.get("code") == acc.tier), None) or {"normal": "عادی"}.get(acc.tier, acc.tier)
    orders = (await db.execute(select(Order).where(Order.user_id == uid).order_by(Order.id.desc()).limit(30))).scalars().all()
    txs = (await db.execute(select(WalletTransaction).where(WalletTransaction.wallet_id == w.id).order_by(WalletTransaction.id.desc()).limit(50))).scalars().all()
    stats = (await db.execute(select(func.count(), func.coalesce(func.sum(Order.total), 0)).where(Order.user_id == uid, Order.status == "completed"))).one()
    await db.commit()
    return ok({**S.user(u, permissions_of(u)), "blocked_reason": u.blocked_reason, "last_login_at": S.dt(u.last_login_at),
               "wallet": S.wallet(w), "loyalty": {"points": acc.points, "lifetime_points": acc.lifetime_points, "tier": acc.tier, "tier_name": tier_name},
               "orders": [S.order(o, with_items=False) for o in orders], "transactions": [S.wallet_tx(t) for t in txs],
               "stats": {"completed_orders": stats[0], "total_spent": S.money(stats[1])}})


class BlockIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post("/users/{uid}/block", summary="مسدودسازی با ثبت دلیل")
async def block(uid: int, body: BlockIn, request: Request, auth: Auth = Depends(require_perm("users.manage")), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, uid)
    if not u:
        raise NotFound("کاربر یافت نشد.")
    if u.id == auth.user.id:
        raise Conflict("امکان مسدودسازی حساب خودتان وجود ندارد.")
    if "owner" in {r.code for r in u.roles} and "roles.manage" not in permissions_of(auth.user):
        raise Forbidden("فقط مالک می‌تواند مالک دیگری را مسدود کند.")
    u.status, u.blocked_reason = "blocked", body.reason
    await auth_service.revoke_all(db, uid)
    await log(db, request, auth, "user.block", "user", uid, None, {"reason": body.reason})
    await db.commit()
    return ok()


@router.post("/users/{uid}/unblock")
async def unblock(uid: int, request: Request, auth: Auth = Depends(require_perm("users.manage")), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, uid)
    if not u:
        raise NotFound("کاربر یافت نشد.")
    u.status, u.blocked_reason = "active", None
    await log(db, request, auth, "user.unblock", "user", uid)
    await db.commit()
    return ok()


class RolesIn(BaseModel):
    roles: list[str] = Field(max_length=10)


@router.get("/roles")
async def roles(auth: Auth = Depends(require_perm("users.view")), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Role).order_by(Role.id))).scalars().all()
    return ok([{"code": r.code, "name": r.name, "permissions": [p.code for p in r.permissions]} for r in rows])


@router.put("/users/{uid}/roles", summary="مدیریت سطح دسترسی (فقط مالک)")
async def set_roles(uid: int, body: RolesIn, request: Request, auth: Auth = Depends(require_perm("roles.manage")), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, uid)
    if not u or not u.phone:
        raise NotFound("کاربر یافت نشد یا شماره موبایل ندارد.")
    if u.id == auth.user.id and "owner" not in body.roles:
        raise Conflict("مالک نمی‌تواند نقش مالکیت خود را حذف کند.")
    found = (await db.execute(select(Role).where(Role.code.in_(body.roles)))).scalars().all()
    if len(found) != len(set(body.roles)):
        raise NotFound("یکی از نقش‌ها نامعتبر است.")
    before = [r.code for r in u.roles]
    await db.execute(delete(UserRole).where(UserRole.user_id == uid))
    for r in found:
        db.add(UserRole(user_id=uid, role_id=r.id))
    u.is_staff = bool(found)
    await auth_service.revoke_all(db, uid)  # force re-login with new privileges
    await log(db, request, auth, "user.roles", "user", uid, {"roles": before}, {"roles": body.roles})
    await db.commit()
    return ok()


class ReasonIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


@router.post("/users/{uid}/mfa-reset", summary="بازنشانی احراز هویت دومرحله‌ای کارمند (فقط مالک، برای گم‌شدن دستگاه)")
async def mfa_reset(uid: int, body: ReasonIn, request: Request, auth: Auth = Depends(require_perm("roles.manage")), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, uid)
    if not u:
        raise NotFound("کاربر یافت نشد.")
    if u.id == auth.user.id:
        raise Conflict("برای بازنشانی TOTP خودتان از مالک دیگر یا اسکریپت create_owner استفاده کنید.")
    u.totp_secret_enc, u.totp_enabled = None, False
    await auth_service.revoke_all(db, uid)  # the user must sign in again and re-enrol
    await log(db, request, auth, "user.mfa_reset", "user", uid, None, {"reason": body.reason})
    await db.commit()
    return ok()


class AdjustIn(BaseModel):
    direction: str = Field(pattern="^(credit|debit)$")
    amount: Decimal = Field(gt=0, le=1_000_000_000, decimal_places=0)
    reason: str = Field(min_length=5, max_length=300)
    request_id: uuid.UUID = Field(description="شناسه یکتای درخواست برای جلوگیری از ثبت تکراری")


@router.post("/users/{uid}/wallet-adjust", summary="اصلاح موجودی کیف پول (ثبت در دفتر کل)")
async def wallet_adjust(uid: int, body: AdjustIn, request: Request, auth: Auth = Depends(require_perm("finance.manage")),
                        db: AsyncSession = Depends(get_db)):
    if not await db.get(User, uid):
        raise NotFound("کاربر یافت نشد.")
    fn = wallet.credit if body.direction == "credit" else wallet.debit
    tx = await fn(db, uid, body.amount, tx_type="adjustment", description=f"اصلاح مدیریتی: {body.reason}",
                  idem_key=f"admin-adjust:{body.request_id}", counter_account=ledger.ADJUSTMENTS, reference_type="admin",
                  reference_id=auth.user.id, created_by=auth.user.id)
    await log(db, request, auth, "wallet.adjust", "user", uid, None, {"direction": body.direction, "amount": str(body.amount), "reason": body.reason})
    await db.commit()
    return ok(S.wallet_tx(tx))


class PointsIn(BaseModel):
    points: int = Field(ge=-1_000_000, le=1_000_000)
    reason: str = Field(min_length=3, max_length=200)
    request_id: uuid.UUID


@router.post("/users/{uid}/loyalty", summary="اعطای/کسر امتیاز")
async def grant_points(uid: int, body: PointsIn, request: Request, auth: Auth = Depends(require_perm("coupons.manage")),
                       db: AsyncSession = Depends(get_db)):
    await loyalty.admin_grant(db, uid, body.points, body.reason, f"admin-points:{body.request_id}")
    await log(db, request, auth, "loyalty.grant", "user", uid, None, body.model_dump(mode="json"))
    await db.commit()
    return ok()
