from __future__ import annotations

from fastapi import Request

from app.api.deps import Auth, client_ip
from app.services.audit import audit


async def log(db, request: Request, auth: Auth, action: str, entity_type: str | None = None, entity_id=None,
              before: dict | None = None, after: dict | None = None) -> None:
    await audit(db, auth.user.id, action, entity_type, entity_id, before, after, client_ip(request), request.headers.get("user-agent"))
