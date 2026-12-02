"""Supplier catalogue / rate / balance synchronisation (manual from admin or scheduled by the worker)."""
from __future__ import annotations

import logging

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import FeatureDisabled, NotFound
from app.models import ExchangeRate, Product, Provider, ProviderProduct
from app.providers.base import ProviderDisabled, ProviderError
from app.providers.registry import get_provider
from app.services.common import utcnow

logger = logging.getLogger("provider_sync")
MAX_PAGES = 50


async def _row(db: AsyncSession, code: str) -> Provider:
    row = (await db.execute(select(Provider).where(Provider.code == code))).scalar_one_or_none()
    if not row:
        raise NotFound("تأمین‌کننده یافت نشد.")
    return row


def _impl(code: str):
    impl = get_provider(code)
    if impl is None or not impl.enabled:
        raise FeatureDisabled(f"تأمین‌کننده {code} پیکربندی نشده است (متغیرهای IRMARKET_* را تنظیم کنید).", code="provider_disabled")
    return impl


async def check_provider(db: AsyncSession, code: str) -> Provider:
    row = await _row(db, code)
    row.last_check_at = utcnow()
    try:
        impl = _impl(code)
        bal, cur = await impl.get_balance()
        row.balance, row.balance_currency, row.last_check_ok, row.last_error = bal, cur, True, None
        info_fn = getattr(impl, "account_info", None)
        if info_fn is not None:  # key prefix / discount / lanes / daily cap — non-secret, for the admin panel
            try:
                row.config = {**(row.config or {}), "account": await info_fn()}
            except ProviderError as exc:
                logger.warning("account info failed", extra={"extra_data": {"error": str(exc)[:200]}})
    except (ProviderError, FeatureDisabled) as exc:
        row.last_check_ok, row.last_error = False, str(exc)[:500]
    return row


async def sync_rates(db: AsyncSession, code: str = "irmarket") -> int:
    impl = _impl(code)
    rates = await impl.get_rates()
    for cur, val in rates.items():
        db.add(ExchangeRate(currency=cur, rate_toman=val, source=code))
    return len(rates)


async def sync_products(db: AsyncSession, code: str) -> int:
    row = await _row(db, code)
    impl = _impl(code)
    count = 0
    now = utcnow()
    for page in range(1, MAX_PAGES + 1):
        try:
            items = await impl.list_products(page)
        except ProviderError as exc:
            row.last_check_ok, row.last_error, row.last_check_at = False, str(exc)[:500], now
            raise FeatureDisabled(f"دریافت محصولات از تأمین‌کننده ناموفق بود: {exc}", code="provider_error") from exc
        if not items:
            break
        for it in items:
            stmt = insert(ProviderProduct).values(
                provider_id=row.id, external_id=it.external_id, title=it.title, category_external_id=it.category_external_id,
                cost_price=it.cost_price, currency=it.currency, in_stock=it.in_stock, stock=it.stock, raw=it.raw, synced_at=now,
            ).on_conflict_do_update(constraint="uq_provider_product_ext", set_={
                "title": it.title, "cost_price": it.cost_price, "currency": it.currency, "in_stock": it.in_stock,
                "stock": it.stock, "raw": it.raw, "synced_at": now, "category_external_id": it.category_external_id})
            await db.execute(stmt)
            count += 1
        if len(items) < 10:
            break
    # products the supplier no longer lists can't be bought — keep the row (history), mark it unavailable
    await db.execute(update(ProviderProduct).where(ProviderProduct.provider_id == row.id, ProviderProduct.synced_at < now)
                     .values(in_stock=False, stock=0))
    # linked products follow the supplier cost automatically (sale price is then recomputed dynamically)
    linked = (await db.execute(select(Product.id, ProviderProduct.cost_price, ProviderProduct.currency)
                               .join(ProviderProduct, ProviderProduct.id == Product.provider_product_id)
                               .where(ProviderProduct.provider_id == row.id, ProviderProduct.cost_price.is_not(None)))).all()
    for pid, cost, cur in linked:
        await db.execute(update(Product).where(Product.id == pid).values(cost_price=cost, cost_currency=cur))
    try:
        await sync_rates(db, code)
    except ProviderError as exc:
        logger.warning("rate sync failed", extra={"extra_data": {"error": str(exc)[:200]}})
    row.last_check_ok, row.last_error, row.last_check_at = True, None, now
    return count
