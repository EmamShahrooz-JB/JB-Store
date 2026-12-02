from decimal import Decimal

import pytest

from app.core.money import D, round_up_to
from app.models import Product, ProductVariant
from app.services.pricing import PricingUnavailable, quote

CFG = {"default_profit_percent": "10", "global_fee_toman": "0", "tax_percent": "0", "rounding_step_toman": "1000"}


def P(**kw):
    base = dict(cost_price=None, cost_currency="USD", fixed_price=None, profit_percent=None, extra_fee=Decimal(0),
                discount_percent=None, compare_at_price=None)
    base.update(kw)
    return Product(**base)


def test_float_rejected():
    with pytest.raises(TypeError):
        D(1.1)


def test_dynamic_price_formula():
    q = quote(P(cost_price=Decimal("10.5")), None, {"USD": Decimal("60000")}, CFG)
    # 10.5 * 60000 = 630000 ; +10% = 693000 ; rounded up to 1000
    assert q.unit_price == Decimal("693000")
    assert q.unit_cost_toman == Decimal("630000")
    assert q.exchange_rate == Decimal("60000")


def test_product_profit_override_extra_fee_and_rounding():
    q = quote(P(cost_price=Decimal("1.234"), profit_percent=Decimal("20"), extra_fee=Decimal("1500")), None, {"USD": Decimal("61111")}, CFG)
    raw = Decimal("1.234") * Decimal("61111") * Decimal("1.2") + Decimal("1500")
    assert q.unit_price == round_up_to(raw, 1000)
    assert q.unit_price % 1000 == 0 and q.unit_price >= raw


def test_discount_shows_compare_at():
    q = quote(P(fixed_price=Decimal("200000"), discount_percent=Decimal("25")), None, {}, CFG)
    assert q.unit_price == Decimal("150000") and q.compare_at == Decimal("200000") and q.discount_percent == 25


def test_tax():
    q = quote(P(cost_price=Decimal("100000"), cost_currency="IRT"), None, {}, {**CFG, "tax_percent": "10"})
    assert q.unit_price == Decimal("121000")


def test_variant_overrides():
    q = quote(P(fixed_price=Decimal("50000")), ProductVariant(fixed_price=Decimal("80000")), {}, CFG)
    assert q.unit_price == Decimal("80000")


def test_missing_rate_is_unavailable_not_zero():
    with pytest.raises(PricingUnavailable):
        quote(P(cost_price=Decimal("3")), None, {}, CFG)
    with pytest.raises(PricingUnavailable):
        quote(P(), None, {}, CFG)
