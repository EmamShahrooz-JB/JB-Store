"""Server-side dynamic pricing. sale = cost * rate * (1 + profit%) + fees (+tax), minus product discount, rounded up."""
from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.money import D, ZERO, round_up_to, toman
from app.models import ExchangeRate, Product, ProductVariant
from app.services.settings_service import get_setting

LOCAL_CURRENCIES = {"IRT", "TOMAN"}


class PricingUnavailable(Exception):
    pass


@dataclass
class Quote:
    unit_price: Decimal
    compare_at: Decimal | None
    discount_percent: int
    unit_cost: Decimal | None
    cost_currency: str | None
    exchange_rate: Decimal | None
    unit_cost_toman: Decimal = ZERO
    available: bool = True
    reason: str | None = None
    meta: dict = field(default_factory=dict)


async def latest_rates(db: AsyncSession) -> dict[str, Decimal]:
    rows = (await db.execute(
        select(ExchangeRate.currency, ExchangeRate.rate_toman)
        .distinct(ExchangeRate.currency)
        .order_by(ExchangeRate.currency, ExchangeRate.created_at.desc(), ExchangeRate.id.desc())
    )).all()
    return {c: D(r) for c, r in rows}


async def pricing_context(db: AsyncSession) -> tuple[dict[str, Decimal], dict]:
    return await latest_rates(db), await get_setting(db, "pricing")


def quote(product: Product, variant: ProductVariant | None, rates: dict[str, Decimal], cfg: dict) -> Quote:
    step = D(cfg.get("rounding_step_toman", "1000"))
    cost = variant.cost_price if (variant and variant.cost_price is not None) else product.cost_price
    currency = (product.cost_currency or "USD").upper()
    rate: Decimal | None = None
    cost_toman = ZERO
    if cost is not None:
        if currency in LOCAL_CURRENCIES:
            rate = Decimal(1)
        else:
            rate = rates.get(currency)
        if rate is not None:
            cost_toman = D(cost) * rate

    fixed = variant.fixed_price if (variant and variant.fixed_price is not None) else product.fixed_price
    if fixed is not None:
        base = D(fixed)
    else:
        if cost is None:
            raise PricingUnavailable("قیمت خرید محصول تعریف نشده است.")
        if rate is None:
            raise PricingUnavailable(f"نرخ ارز {currency} ثبت نشده است.")
        profit = D(product.profit_percent) if product.profit_percent is not None else D(cfg.get("default_profit_percent", "0"))
        base = cost_toman * (1 + profit / 100) + D(product.extra_fee or 0) + D(cfg.get("global_fee_toman", "0"))
        tax = D(cfg.get("tax_percent", "0"))
        if tax > 0:
            base = base * (1 + tax / 100)

    disc = D(product.discount_percent or 0)
    if disc > 0:
        final = round_up_to(base * (1 - disc / 100), step)
        compare_at = round_up_to(base, step)
    else:
        final = round_up_to(base, step) if fixed is None else toman(base)
        compare_at = D(product.compare_at_price) if product.compare_at_price and D(product.compare_at_price) > final else None
    pct = int(((compare_at - final) * 100 / compare_at).to_integral_value()) if compare_at else 0
    return Quote(unit_price=final, compare_at=compare_at, discount_percent=pct,
                 unit_cost=D(cost) if cost is not None else None, cost_currency=currency if cost is not None else None,
                 exchange_rate=rate, unit_cost_toman=toman(cost_toman))


def safe_quote(product: Product, variant: ProductVariant | None, rates, cfg) -> Quote:
    try:
        return quote(product, variant, rates, cfg)
    except PricingUnavailable as exc:
        return Quote(unit_price=ZERO, compare_at=None, discount_percent=0, unit_cost=None, cost_currency=None,
                     exchange_rate=None, available=False, reason=str(exc))
