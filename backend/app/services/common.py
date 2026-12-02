from __future__ import annotations

import re
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.core.crypto import random_code

TEHRAN = ZoneInfo(settings.TIMEZONE)
_FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def local_now() -> datetime:
    return datetime.now(TEHRAN)


def normalize_digits(value: str) -> str:
    return value.translate(_FA_DIGITS)


def new_order_number() -> str:
    return f"JB-{local_now():%y%m}{random_code(6, '0123456789')}"


def new_ticket_number() -> str:
    return f"T-{random_code(8, '0123456789')}"


_SLUG_RE = re.compile(r"[^\w\u0600-\u06FF]+", re.U)


def slugify(text: str) -> str:
    slug = _SLUG_RE.sub("-", normalize_digits(text.strip().lower())).strip("-")
    return slug[:120] or random_code(8).lower()
