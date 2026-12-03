from __future__ import annotations

import copy
from decimal import Decimal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, permissions_of, require_perm, require_staff
from app.api.responses import ok, page_meta
from app.api.v1.admin.common import log
from app.core.database import get_db
from app.core.errors import FeatureDisabled, ValidationFailed, fa_validation_message
import orjson
from fastapi.responses import Response

from app.models import AdminAuditLog, ExchangeRate, Provider, User

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
from app.schemas import serializers as S
from app.schemas import settings_schemas
from app.services import ai, reports
from app.services import health as health_service
from app.services import sms as sms_service
from app.core.config import settings
from app.core.crypto import random_digits
from app.core.ratelimit import hit
from app.services.settings_service import DEFAULTS, EDITABLE_KEYS, all_settings, set_setting

router = APIRouter()


@router.get("/me", summary="اطلاعات مدیر و دسترسی‌ها")
async def admin_me(auth: Auth = Depends(require_staff(mfa=False))):
    from app.core.config import settings as cfg
    return ok({**S.user(auth.user, permissions_of(auth.user)), "mfa_passed": auth.session.mfa_passed,
               "mfa_policy": cfg.ADMIN_REQUIRE_MFA, "role_names": {r.code: r.name for r in auth.user.roles}})


@router.get("/dashboard")
async def dashboard(auth: Auth = Depends(require_perm("dashboard.view")), db: AsyncSession = Depends(get_db)):
    data = await reports.dashboard(db)
    data["system"] = await health_service.check(detailed=True)
    data["finance_visible"] = "finance.view" in permissions_of(auth.user)
    if not data["finance_visible"]:
        data = _strip_financials(data)
    return ok(data)


@router.get("/badges", summary="شمارنده‌های سبک منوی کنسول (فقط بخش‌های مجاز)")
async def badges(auth: Auth = Depends(require_staff()), db: AsyncSession = Depends(get_db)):
    """Counts of items waiting for staff action. Polled by the console shell, so it is a handful of indexed COUNTs only."""
    from app.models import AffiliatePayout, Order, Ticket

    perms = permissions_of(auth.user)

    async def count(stmt) -> int:
        return int((await db.execute(stmt)).scalar_one() or 0)

    out: dict[str, int] = {}
    if "orders.view" in perms:
        out["orders_active"] = await count(select(func.count()).select_from(Order)
                                           .where(Order.status.in_(("paid", "processing", "submitted_to_provider"))))
        out["orders_failed"] = await count(select(func.count()).select_from(Order).where(Order.status == "failed"))
        from app.models import RefundRequest
        out["refunds_pending"] = await count(select(func.count()).select_from(RefundRequest).where(RefundRequest.status == "pending"))
    if "tickets.manage" in perms:
        out["tickets_waiting"] = await count(select(func.count()).select_from(Ticket).where(Ticket.status.in_(("open", "waiting"))))
    if "reviews.manage" in perms:
        from app.models import ProductQuestion, ProductReview
        out["reviews_pending"] = await count(select(func.count()).select_from(ProductReview).where(ProductReview.status == "pending"))
        out["questions_pending"] = await count(select(func.count()).select_from(ProductQuestion).where(ProductQuestion.status == "pending"))
    if "affiliates.manage" in perms:
        out["payouts_requested"] = await count(select(func.count()).select_from(AffiliatePayout)
                                               .where(AffiliatePayout.status == "requested"))
    return ok(out)


_FINANCIAL_KPIS = ("sales_today", "sales_month", "revenue_total", "profit_estimate", "wallet_liability", "payments_success")


def _strip_financials(data: dict) -> dict:
    """Operational view for staff without finance.view (support, orders/product operators): counts only, no money."""
    for k in _FINANCIAL_KPIS:
        data.pop(k, None)
    ch = data.get("charts", {})
    data["charts"] = {
        "daily": [{"date": r["date"], "orders": r["orders"]} for r in ch.get("daily", [])],
        "new_users": ch.get("new_users", []),
        "top_products": [{"title": r["title"], "quantity": r["quantity"]} for r in ch.get("top_products", [])],
        "monthly": [], "payment_methods": [],
    }
    data["providers"] = [{**p, "balance": None, "currency": None} for p in data.get("providers", [])]
    return data


@router.get("/system/health")
async def system_health(auth: Auth = Depends(require_perm("dashboard.view"))):
    return ok(await health_service.check(detailed=True))


@router.get("/system/sms", summary="وضعیت سرویس پیامک و اعتبار پنل")
async def sms_status(auth: Auth = Depends(require_perm("settings.manage"))):
    data = sms_service.status()
    data["credit"], data["credit_error"] = None, None
    if data["enabled"]:
        await hit(f"sms-credit:{auth.user.id}", 30, 3600, strict=False)
        try:
            data["credit"] = await sms_service.get_credit()
        except sms_service.SmsError as exc:
            data["credit_error"] = exc.admin_message
        except sms_service.SmsUncertain:
            data["credit_error"] = "پاسخ استعلام اعتبار دریافت نشد."
    return ok(data)


class SmsTestIn(BaseModel):
    phone: str = Field(min_length=10, max_length=20)


@router.post("/system/sms/test", summary="ارسال پیامک آزمایشی با الگوی OTP")
async def sms_test(body: SmsTestIn, request: Request, auth: Auth = Depends(require_perm("settings.manage")),
                   db: AsyncSession = Depends(get_db)):
    from app.services.auth import normalize_phone
    phone = normalize_phone(body.phone)
    if not settings.sms_enabled:
        raise FeatureDisabled("سرویس پیامک پیکربندی نشده است: " + "، ".join(settings.sms_config_problems), code="sms_disabled")
    await hit(f"sms-test:{auth.user.id}", 5, 3600, strict=True)
    sample = random_digits(6)
    result: dict = {"phone": sms_service.mask_phone(phone)}
    try:
        res = await sms_service.send_otp(phone, sample)
        result.update(status="sent", message_id=res.message_id)
    except sms_service.SmsUncertain:
        result.update(status="uncertain", message="درخواست ارسال شد اما پاسخی دریافت نشد؛ وضعیت را در پنل ملی پیامک بررسی کنید.")
    except sms_service.SmsError as exc:
        result.update(status="failed", code=exc.code, kind=exc.kind, message=exc.admin_message)
    await log(db, request, auth, "sms.test", "sms", None, None, {k: v for k, v in result.items() if k != "message"})
    return ok(result)


AUDIT_HEADERS = ["شناسه", "زمان", "مدیر", "عملیات", "نوع موجودیت", "شناسه موجودیت", "IP", "قبل", "بعد"]


@router.get("/audit-logs", summary="لاگ ممیزی (JSON / CSV / Excel)")
async def audit_logs(request: Request, auth: Auth = Depends(require_perm("audit.view")), db: AsyncSession = Depends(get_db),
                     entity_type: str | None = None, entity_id: str | None = Query(default=None, max_length=64),
                     action: str | None = Query(default=None, max_length=64), admin_id: int | None = None,
                     format: str = Query("json", pattern="^(json|csv|xlsx)$"),
                     page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200)):
    stmt = select(AdminAuditLog, User.phone, User.full_name).outerjoin(User, User.id == AdminAuditLog.admin_id)
    if entity_type:
        stmt = stmt.where(AdminAuditLog.entity_type == entity_type)
    if entity_id:
        stmt = stmt.where(AdminAuditLog.entity_id == entity_id)
    if action:
        esc = action.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        stmt = stmt.where(AdminAuditLog.action.ilike(f"{esc}%", escape="\\"))
    if admin_id:
        stmt = stmt.where(AdminAuditLog.admin_id == admin_id)
    stmt = stmt.order_by(AdminAuditLog.id.desc())
    if format != "json":
        rows = (await db.execute(stmt.limit(50000))).all()
        data = [[r.id, r.created_at, (name or phone or ("سیستم" if r.admin_id is None else r.admin_id)), r.action, r.entity_type,
                 r.entity_id, r.ip, orjson.dumps(r.before).decode() if r.before else "", orjson.dumps(r.after).decode() if r.after else ""]
                for r, phone, name in rows]
        await log(db, request, auth, "audit.export", "report", "audit", None, {"format": format, "rows": len(data)})
        await db.commit()
        if format == "csv":
            return Response(reports.to_csv(AUDIT_HEADERS, data), media_type="text/csv; charset=utf-8",
                            headers={"Content-Disposition": 'attachment; filename="jbstore-audit.csv"'})
        return Response(reports.to_xlsx(AUDIT_HEADERS, data), media_type=XLSX,
                        headers={"Content-Disposition": 'attachment; filename="jbstore-audit.xlsx"'})
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.offset((page - 1) * page_size).limit(page_size))).all()
    return ok([{"id": r.id, "admin_id": r.admin_id, "admin": ({"phone": phone, "full_name": name} if r.admin_id else None),
                "action": r.action, "entity_type": r.entity_type, "entity_id": r.entity_id,
                "before": r.before, "after": r.after, "ip": r.ip, "created_at": S.dt(r.created_at)} for r, phone, name in rows],
              page_meta(page, page_size, total))


@router.get("/settings")
async def get_settings(auth: Auth = Depends(require_perm("settings.manage")), db: AsyncSession = Depends(get_db)):
    return ok(await all_settings(db))


class SettingIn(BaseModel):
    value: dict


@router.put("/settings/{key}")
async def put_setting(key: str, body: SettingIn, request: Request, auth: Auth = Depends(require_perm("settings.manage")),
                      db: AsyncSession = Depends(get_db)):
    if key not in EDITABLE_KEYS:
        raise ValidationFailed("کلید تنظیمات نامعتبر است.")
    before = (await all_settings(db)).get(key)
    value = _validate_setting(key, {**copy.deepcopy(DEFAULTS.get(key, {})), **body.value})
    await set_setting(db, key, value, auth.user.id)
    await log(db, request, auth, "settings.update", "setting", key, before, value)
    await db.commit()
    return ok((await all_settings(db))[key])


def _validate_setting(key: str, value: dict) -> dict:
    """Strict typed validation; returns the canonical value to store (see app/schemas/settings_schemas.py)."""
    try:
        return settings_schemas.normalize(key, value)
    except ValidationError as exc:
        details = [{"field": ".".join(str(x) for x in e["loc"]), "message": fa_validation_message(e)} for e in exc.errors()[:10]]
        raise ValidationFailed("مقادیر تنظیمات نامعتبر است.", details=details) from exc


class RateIn(BaseModel):
    currency: str = Field(pattern="^[A-Z]{3,5}$")
    rate_toman: Decimal = Field(gt=0, le=100_000_000)


@router.get("/exchange-rates")
async def rates(auth: Auth = Depends(require_perm("settings.manage")), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(ExchangeRate).order_by(ExchangeRate.id.desc()).limit(100))).scalars().all()
    return ok([{"currency": r.currency, "rate_toman": str(r.rate_toman), "source": r.source, "created_at": S.dt(r.created_at)} for r in rows])


@router.post("/exchange-rates", summary="ثبت دستی نرخ ارز")
async def set_rate(body: RateIn, request: Request, auth: Auth = Depends(require_perm("settings.manage")), db: AsyncSession = Depends(get_db)):
    db.add(ExchangeRate(currency=body.currency, rate_toman=body.rate_toman, source="manual", created_by=auth.user.id))
    await log(db, request, auth, "exchange_rate.set", "exchange_rate", body.currency, None, {"rate": str(body.rate_toman)})
    await db.commit()
    return ok()


@router.post("/ai/sales-report", summary="گزارش مدیریتی هوش مصنوعی (فقط خواندنی)")
async def ai_report(auth: Auth = Depends(require_perm("ai.use", "finance.view")), db: AsyncSession = Depends(get_db)):
    d = await reports.dashboard(db)
    text = "\n".join(f"{k}: {v}" for k, v in d.items() if k not in ("charts", "providers"))
    text += "\nفروش روزانه: " + str(d["charts"]["daily"][-14:]) + "\nپرفروش‌ها: " + str(d["charts"]["top_products"])
    return ok({"report": await ai.sales_report(text)})
