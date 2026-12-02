"""Money helpers. All money is Decimal; Toman amounts are whole numbers."""
from __future__ import annotations

from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal, InvalidOperation

ZERO = Decimal("0")


def D(value) -> Decimal:
    if isinstance(value, Decimal):
        return value
    if isinstance(value, float):
        raise TypeError("float is not allowed for money; use str/int/Decimal")
    try:
        return Decimal(str(value))
    except InvalidOperation as exc:  # pragma: no cover
        raise ValueError(f"invalid money value: {value!r}") from exc


def toman(value) -> Decimal:
    """Round to a whole Toman (half-up)."""
    return D(value).quantize(Decimal("1"), rounding=ROUND_HALF_UP)


def round_up_to(value, step) -> Decimal:
    step = D(step)
    if step <= 0:
        return toman(value)
    return (D(value) / step).to_integral_value(rounding=ROUND_CEILING) * step


def toman_to_rial(value) -> int:
    return int(toman(value) * 10)


_FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def fa_digits(value: object) -> str:
    """Convert Latin digits to Persian digits (display only)."""
    return str(value).translate(_FA_DIGITS)


def fa_toman(amount: object) -> str:
    """Format a Toman amount for user-facing messages: '۶۹۰٬۰۰۰ تومان'. Display only — never parse back."""
    n = int(D(str(amount)))
    return fa_digits(f"{n:,}".replace(",", "٬")) + " تومان"


def plain(value) -> str:
    """Decimal -> plain string (never scientific notation such as '6.9E+5'; DB aggregates may come back normalised)."""
    d = D(value if value is not None else 0)
    return format(d.quantize(Decimal("1")) if d == d.to_integral_value() else d, "f")
