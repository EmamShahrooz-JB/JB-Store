"""Storefront availability (maintenance / store disabled). Enforced server-side on every money-moving entry point
(checkout, wallet & gateway payments, wallet top-up) for web and bots alike; staff are never blocked."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import User
from app.services.settings_service import get_setting

MODES = {"open", "maintenance", "closed"}


class StoreUnavailable(AppError):
    status_code = 503
    code = "store_unavailable"


async def status(db: AsyncSession) -> dict:
    s = await get_setting(db, "site")
    mode = s.get("mode") if s.get("mode") in MODES else "open"
    until = s.get("until") or None
    if mode == "maintenance" and until:
        try:  # a finished maintenance window re-opens the store automatically
            end = datetime.fromisoformat(until)
            if end.tzinfo is None:
                from zoneinfo import ZoneInfo
                end = end.replace(tzinfo=ZoneInfo("Asia/Tehran"))
            if end <= datetime.now(end.tzinfo):
                mode, until = "open", None
        except ValueError:
            until = None
    return {"mode": mode, "message": (s.get("message") or "").strip() or None, "until": until}


def is_staff(user: User | None) -> bool:
    return bool(user and user.is_staff and user.roles)


async def ensure_open(db: AsyncSession, user: User | None) -> None:
    st = await status(db)
    if st["mode"] == "open" or is_staff(user):
        return
    msg = st["message"] or ("فروشگاه در حال به‌روزرسانی است؛ به‌زودی برمی‌گردیم." if st["mode"] == "maintenance"
                            else "فروشگاه موقتاً غیرفعال است.")
    raise StoreUnavailable(msg, details={"mode": st["mode"], "until": st["until"]})
