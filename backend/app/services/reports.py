"""Dashboard KPIs and financial reports (all aggregated in SQL; Tehran-local day buckets)."""
from __future__ import annotations

import csv
import io
from datetime import date, datetime, timedelta

from sqlalchemy import Date, case, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from decimal import Decimal

from app.core.money import D, plain
from app.models import (
    Order, OrderItem, Payment, Product, Provider, Refund, Ticket, User, Wallet, WalletTransaction, AffiliatePayout,
    AffiliateCommission,
)
from app.core.jalali import JALALI_MONTHS, format_jalali, gregorian_to_jalali
from app.services.common import TEHRAN, local_now

REVENUE_STATUSES = ("paid", "processing", "submitted_to_provider", "completed")

# Persian labels for stored codes (reports + CSV/Excel exports). Unknown codes pass through unchanged.
PAYMENT_STATUS_FA = {"initiated": "ایجادشده", "pending": "در انتظار", "succeeded": "موفق", "failed": "ناموفق", "expired": "منقضی"}
PAYMENT_PURPOSE_FA = {"order": "سفارش", "wallet_topup": "شارژ کیف پول"}
GATEWAY_FA = {"zarinpal": "زرین‌پال", "wallet": "کیف پول", "free": "رایگان"}
TX_TYPE_FA = {"topup": "شارژ", "purchase": "خرید", "refund": "استرداد", "giftcard": "گیفت کارت", "adjustment": "اصلاح دستی",
              "overpayment": "اضافه‌پرداخت", "commission": "کمیسیون"}
REFUND_METHOD_FA = {"wallet": "کیف پول", "manual_bank": "واریز بانکی"}
REFUND_STATUS_FA = {"pending": "در انتظار", "completed": "انجام‌شده", "rejected": "ردشده"}
PAYOUT_STATUS_FA = {"requested": "درخواست‌شده", "paid": "پرداخت‌شده", "rejected": "ردشده"}
CHANNEL_FA = {"web": "وب‌سایت", "telegram": "تلگرام", "bale": "بله", "admin": "پنل مدیریت"}


def _labeled(rows, maps: dict[int, dict[str, str]]) -> list[list]:
    out = []
    for r in rows:
        r = list(r)
        for i, m in maps.items():
            if isinstance(r[i], str):
                r[i] = m.get(r[i], r[i])
        out.append(r)
    return out


def _local_day(col):
    return cast(func.timezone(settings.TIMEZONE, col), Date)


def _day_start_utc(days_ago: int = 0) -> datetime:
    now = local_now()
    start = now.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days_ago)
    return start


async def dashboard(db: AsyncSession) -> dict:
    today = _day_start_utc(0)
    month = local_now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    scalar = lambda stmt: db.execute(stmt)  # noqa: E731

    async def one(stmt):
        return (await scalar(stmt)).scalar_one()

    paid = Order.status.in_(REVENUE_STATUSES)
    data = {
        "users_total": await one(select(func.count()).select_from(User).where(User.status != "merged")),
        "users_today": await one(select(func.count()).select_from(User).where(User.created_at >= today)),
        "orders_total": await one(select(func.count()).select_from(Order)),
        "orders_today": await one(select(func.count()).select_from(Order).where(Order.created_at >= today)),
        "sales_today": plain(D(await one(select(func.coalesce(func.sum(Order.total), 0)).where(paid, Order.paid_at >= today)))),
        "sales_month": plain(D(await one(select(func.coalesce(func.sum(Order.total), 0)).where(paid, Order.paid_at >= month)))),
        "revenue_total": plain(D(await one(select(func.coalesce(func.sum(Order.total), 0)).where(Order.status == "completed")))),
        "profit_estimate": plain(D(await one(select(func.coalesce(func.sum(Order.total - Order.cost_total_toman), 0)).where(Order.status == "completed")))),
        "orders_pending": await one(select(func.count()).select_from(Order).where(Order.status.in_(("paid", "processing", "submitted_to_provider")))),
        "orders_failed": await one(select(func.count()).select_from(Order).where(Order.status == "failed")),
        "payments_success": await one(select(func.count()).select_from(Payment).where(Payment.status == "succeeded")),
        "wallet_liability": plain(D(await one(select(func.coalesce(func.sum(Wallet.balance), 0))))),
        "tickets_open": await one(select(func.count()).select_from(Ticket).where(Ticket.status.in_(("open", "waiting")))),
    }
    providers = (await db.execute(select(Provider))).scalars().all()
    data["providers"] = [{"code": p.code, "name": p.name, "active": p.is_active, "ok": p.last_check_ok,
                          "checked_at": p.last_check_at.isoformat() if p.last_check_at else None,
                          "balance": str(p.balance) if p.balance is not None else None, "currency": p.balance_currency,
                          "error": p.last_error} for p in providers]
    data["charts"] = await charts(db)
    return data


async def charts(db: AsyncSession, days: int = 30) -> dict:
    start = _day_start_utc(days - 1)
    day = _local_day(Order.paid_at)
    daily = (await db.execute(select(day, func.count(), func.coalesce(func.sum(Order.total), 0),
                                     func.coalesce(func.sum(Order.total - Order.cost_total_toman), 0))
                              .where(Order.status.in_(REVENUE_STATUSES), Order.paid_at >= start).group_by(day).order_by(day))).all()
    # Monthly buckets follow the Solar Hijri calendar: aggregate Tehran-local days in SQL, then fold them into Jalali months.
    per_day = (await db.execute(select(day, func.count(), func.coalesce(func.sum(Order.total), 0))
                                .where(Order.status.in_(REVENUE_STATUSES), Order.paid_at >= start - timedelta(days=365))
                                .group_by(day).order_by(day))).all()
    months: dict[tuple[int, int], list] = {}
    for d, c, total in per_day:
        jy, jm, _ = gregorian_to_jalali(d.year, d.month, d.day)
        bucket = months.setdefault((jy, jm), [0, D(0)])
        bucket[0] += c
        bucket[1] += D(total)
    uday = _local_day(User.created_at)
    users = (await db.execute(select(uday, func.count()).where(User.created_at >= start).group_by(uday).order_by(uday))).all()
    top = (await db.execute(select(OrderItem.title, func.sum(OrderItem.quantity), func.sum(OrderItem.line_total))
                            .join(Order, Order.id == OrderItem.order_id).where(Order.status == "completed")
                            .group_by(OrderItem.title).order_by(func.sum(OrderItem.quantity).desc()).limit(8))).all()
    methods = (await db.execute(select(Payment.gateway, func.count(), func.coalesce(func.sum(Payment.amount), 0))
                                .where(Payment.status == "succeeded").group_by(Payment.gateway))).all()
    return {
        "daily": [{"date": str(d), "orders": c, "sales": plain(D(s)), "profit": plain(D(p))} for d, c, s, p in daily],
        "monthly": [{"month": f"{jy}-{jm:02d}", "label": f"{JALALI_MONTHS[jm - 1]} {jy}", "orders": c, "sales": plain(total)}
                    for (jy, jm), (c, total) in sorted(months.items())],
        "new_users": [{"date": str(d), "count": c} for d, c in users],
        "top_products": [{"title": t, "quantity": int(q), "sales": plain(D(s))} for t, q, s in top],
        "payment_methods": [{"method": g, "count": c, "amount": plain(D(a))} for g, c, a in methods],
    }


REPORTS = {"payments", "refunds", "topups", "orders", "profit", "wallet_liabilities", "payouts"}


async def finance_report(db: AsyncSession, kind: str, start: datetime | None, end: datetime | None) -> tuple[list[str], list[list]]:
    def rng(col, stmt):
        if start:
            stmt = stmt.where(col >= start)
        if end:
            stmt = stmt.where(col < end)
        return stmt

    if kind == "payments":
        rows = (await db.execute(rng(Payment.created_at, select(Payment.public_id, Payment.created_at, Payment.purpose, Payment.gateway,
                                                                Payment.amount, Payment.status, Payment.ref_id, Payment.user_id)
                                     .order_by(Payment.id.desc()).limit(20000)))).all()
        return (["شناسه", "تاریخ", "نوع", "درگاه", "مبلغ", "وضعیت", "کد پیگیری", "کاربر"],
                _labeled(rows, {2: PAYMENT_PURPOSE_FA, 3: GATEWAY_FA, 5: PAYMENT_STATUS_FA}))
    if kind == "refunds":
        rows = (await db.execute(rng(Refund.created_at, select(Refund.id, Refund.created_at, Order.number, Refund.amount, Refund.method,
                                                               Refund.status, Refund.reason).join(Order, Order.id == Refund.order_id)
                                     .order_by(Refund.id.desc()).limit(20000)))).all()
        return ["شناسه", "تاریخ", "سفارش", "مبلغ", "روش", "وضعیت", "دلیل"], _labeled(rows, {4: REFUND_METHOD_FA, 5: REFUND_STATUS_FA})
    if kind == "topups":
        rows = (await db.execute(rng(WalletTransaction.created_at, select(WalletTransaction.public_id, WalletTransaction.created_at,
                                                                          WalletTransaction.type, WalletTransaction.amount, Wallet.user_id)
                                     .join(Wallet, Wallet.id == WalletTransaction.wallet_id)
                                     .where(WalletTransaction.direction == "credit", WalletTransaction.type.in_(("topup", "giftcard", "adjustment")))
                                     .order_by(WalletTransaction.id.desc()).limit(20000)))).all()
        return ["شناسه", "تاریخ", "نوع", "مبلغ", "کاربر"], _labeled(rows, {2: TX_TYPE_FA})
    if kind == "orders":
        rows = (await db.execute(rng(Order.created_at, select(Order.number, Order.created_at, Order.status, Order.channel, Order.subtotal,
                                                              Order.discount_total, Order.total, Order.payment_method, Order.user_id)
                                     .order_by(Order.id.desc()).limit(20000)))).all()
        from app.services.orders import STATUS_FA
        return (["شماره", "تاریخ", "وضعیت", "کانال", "جمع", "تخفیف", "مبلغ نهایی", "روش پرداخت", "کاربر"],
                _labeled(rows, {2: STATUS_FA, 3: CHANNEL_FA, 7: GATEWAY_FA}))
    if kind == "profit":
        day = _local_day(Order.completed_at)
        rows = (await db.execute(rng(Order.completed_at, select(day, func.count(), func.sum(Order.total), func.sum(Order.cost_total_toman),
                                                                func.sum(Order.total - Order.cost_total_toman))
                                     .where(Order.status == "completed").group_by(day).order_by(day)))).all()
        return ["روز", "تعداد", "فروش", "بهای تمام‌شده", "سود"], [list(r) for r in rows]
    if kind == "wallet_liabilities":
        rows = (await db.execute(select(Wallet.user_id, User.phone, Wallet.balance).join(User, User.id == Wallet.user_id)
                                 .where(Wallet.balance > 0).order_by(Wallet.balance.desc()))).all()
        return ["کاربر", "موبایل", "موجودی (بدهی فروشگاه)"], [list(r) for r in rows]
    if kind == "payouts":
        rows = (await db.execute(rng(AffiliatePayout.created_at, select(AffiliatePayout.id, AffiliatePayout.created_at, AffiliatePayout.affiliate_id,
                                                                        AffiliatePayout.amount, AffiliatePayout.iban, AffiliatePayout.status)
                                     .order_by(AffiliatePayout.id.desc())))).all()
        return ["شناسه", "تاریخ", "همکار", "مبلغ", "شبا", "وضعیت"], _labeled(rows, {5: PAYOUT_STATUS_FA})
    raise ValueError(kind)


def _cell(v):
    if isinstance(v, datetime):
        return format_jalali(v)  # Solar Hijri, Asia/Tehran
    if isinstance(v, date):
        return format_jalali(v)
    if isinstance(v, Decimal):
        return plain(v)
    return "" if v is None else str(v)


def _xlsx_cell(v):
    """Keep amounts numeric in Excel (sortable/summable). Integers beyond Excel's 15-digit precision stay text."""
    if isinstance(v, bool):
        return "بله" if v else "خیر"
    if isinstance(v, (int, Decimal)) and D(v) == D(v).to_integral_value() and abs(D(v)) < 10**15:
        return int(v)
    if isinstance(v, Decimal):
        return plain(v)
    return _safe_csv(_cell(v))


def to_csv(headers: list[str], rows: list[list]) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(headers)
    for r in rows:
        w.writerow([_safe_csv(_cell(c)) for c in r])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def _safe_csv(v: str) -> str:
    return "'" + v if v[:1] in ("=", "+", "-", "@") and not v.lstrip("-").replace(".", "").isdigit() else v  # CSV injection guard


def to_xlsx(headers: list[str], rows: list[list]) -> bytes:
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.sheet_view.rightToLeft = True
    ws.append(headers)
    for r in rows:
        ws.append([_xlsx_cell(c) for c in r])
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
