"""Uniform error model: {"ok": false, "error": {"code", "message", "details"}}."""
from __future__ import annotations

from typing import Any


class AppError(Exception):
    status_code = 400
    code = "bad_request"

    def __init__(self, message: str, code: str | None = None, status_code: int | None = None, details: Any = None):
        super().__init__(message)
        self.message = message
        if code:
            self.code = code
        if status_code:
            self.status_code = status_code
        self.details = details


class NotFound(AppError):
    status_code = 404
    code = "not_found"


class Unauthorized(AppError):
    status_code = 401
    code = "unauthorized"


class Forbidden(AppError):
    status_code = 403
    code = "forbidden"


class Conflict(AppError):
    status_code = 409
    code = "conflict"


class FeatureDisabled(AppError):
    status_code = 503
    code = "feature_disabled"


class RateLimited(AppError):
    status_code = 429
    code = "rate_limited"


class ValidationFailed(AppError):
    status_code = 422
    code = "validation_error"


def _n(v) -> str:
    """Render a constraint number with Persian digits (no scientific notation)."""
    from decimal import Decimal
    try:
        d = Decimal(str(v))
        s = format(d.normalize(), "f") if d != d.to_integral_value() else f"{int(d):,}"
    except Exception:  # noqa: BLE001
        s = str(v)
    return s.translate(str.maketrans("0123456789,", "۰۱۲۳۴۵۶۷۸۹٬"))


def fa_validation_message(err: dict) -> str:
    """Persian message for one pydantic error dict (falls back to the original text)."""
    t, ctx = err.get("type", ""), err.get("ctx") or {}
    table = {
        "missing": "این فیلد الزامی است.",
        "extra_forbidden": "این فیلد مجاز نیست.",
        "greater_than_equal": lambda: f"باید بزرگ‌تر یا مساوی {_n(ctx.get('ge'))} باشد.",
        "greater_than": lambda: f"باید بزرگ‌تر از {_n(ctx.get('gt'))} باشد.",
        "less_than_equal": lambda: f"باید کوچک‌تر یا مساوی {_n(ctx.get('le'))} باشد.",
        "less_than": lambda: f"باید کوچک‌تر از {_n(ctx.get('lt'))} باشد.",
        "string_too_long": lambda: f"حداکثر {_n(ctx.get('max_length'))} کاراکتر مجاز است.",
        "string_too_short": lambda: f"حداقل {_n(ctx.get('min_length'))} کاراکتر لازم است.",
        "too_long": lambda: f"حداکثر {_n(ctx.get('max_length'))} مورد مجاز است.",
        "too_short": lambda: f"حداقل {_n(ctx.get('min_length'))} مورد لازم است.",
        "string_pattern_mismatch": "قالب مقدار نامعتبر است.",
        "int_parsing": "باید عدد صحیح باشد.", "int_from_float": "باید عدد صحیح باشد.", "int_type": "باید عدد صحیح باشد.",
        "decimal_parsing": "باید عدد باشد.", "decimal_type": "باید عدد باشد.", "float_parsing": "باید عدد باشد.",
        "decimal_max_places": lambda: "باید عدد صحیح (بدون اعشار) باشد." if not ctx.get("decimal_places") else f"حداکثر {_n(ctx.get('decimal_places'))} رقم اعشار مجاز است.",
        "decimal_max_digits": "تعداد ارقام بیش از حد مجاز است.",
        "bool_parsing": "باید بله/خیر باشد.", "bool_type": "باید بله/خیر باشد.",
        "string_type": "باید متن باشد.", "list_type": "باید فهرست باشد.", "dict_type": "قالب نامعتبر است.",
        "literal_error": "مقدار انتخاب‌شده مجاز نیست.", "enum": "مقدار انتخاب‌شده مجاز نیست.",
        "json_invalid": "بدنه درخواست JSON معتبر نیست.",
    }
    if t == "value_error":
        return str(err.get("msg", "")).removeprefix("Value error, ")
    m = table.get(t)
    if m is None:
        return str(err.get("msg", "مقدار نامعتبر است."))
    return m() if callable(m) else m
