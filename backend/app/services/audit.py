from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import redact
from app.models import AdminAuditLog, UserActivity


async def audit(db: AsyncSession, admin_id: int | None, action: str, entity_type: str | None = None,
                entity_id=None, before: dict | None = None, after: dict | None = None,
                ip: str | None = None, user_agent: str | None = None) -> None:
    db.add(AdminAuditLog(
        admin_id=admin_id, action=action, entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        before=redact(before) if before else None, after=redact(after) if after else None,
        ip=ip, user_agent=(user_agent or "")[:300] or None,
    ))


async def activity(db: AsyncSession, user_id: int, action: str, ip: str | None = None,
                   user_agent: str | None = None, **meta) -> None:
    db.add(UserActivity(user_id=user_id, action=action, ip=ip, user_agent=(user_agent or "")[:300] or None, meta=meta or None))
