from __future__ import annotations

import os

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, current_auth
from app.api.responses import ok, page_meta
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import NotFound
from app.models import Ticket, TicketMessage
from app.schemas import serializers as S
from app.services import tickets as ticket_service
from app.services import file_store
from app.services.uploads import save_upload

router = APIRouter(prefix="/tickets", tags=["tickets"])


class RateIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=500)


@router.get("/meta")
async def meta():
    from app.services import ai
    return ok({"categories": ticket_service.CATEGORIES, "priorities": list(ticket_service.PRIORITIES), "assistant_enabled": ai.enabled()})


@router.get("")
async def list_tickets(auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db),
                       page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=50)):
    stmt = select(Ticket).where(Ticket.user_id == auth.user.id)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(Ticket.updated_at.desc()).offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return ok([S.ticket(t) for t in rows], page_meta(page, page_size, total))


@router.post("", summary="ایجاد تیکت (multipart برای پیوست)")
async def create(subject: str = Form(max_length=200), body: str = Form(max_length=5000), category: str = Form("general"),
                 priority: str = Form("normal"), order_number: str | None = Form(None), attachment: UploadFile | None = File(None),
                 auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    att = await save_upload(attachment, "tickets", db=db) if attachment and attachment.filename else None
    t = await ticket_service.create(db, auth.user, subject, body, category, priority, auth.channel, order_number or None, att)
    await db.commit()
    return ok(S.ticket(t))


@router.get("/{number}")
async def get_ticket(number: str, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    t = await ticket_service.get_for_user(db, auth.user.id, number)
    msgs = await ticket_service.messages(db, t.id)
    return ok({**S.ticket(t), "messages": [S.ticket_message(m) for m in msgs]})


@router.post("/{number}/messages")
async def reply(number: str, body: str = Form(max_length=5000), attachment: UploadFile | None = File(None),
                auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    att = await save_upload(attachment, "tickets", db=db) if attachment and attachment.filename else None
    t = await ticket_service.user_reply(db, auth.user, number, body, att)
    await db.commit()
    return ok(S.ticket(t))


@router.post("/{number}/close")
async def close(number: str, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    t = await ticket_service.get_for_user(db, auth.user.id, number)
    await ticket_service.close(db, t)
    await db.commit()
    return ok(S.ticket(t))


@router.post("/{number}/rate")
async def rate(number: str, body: RateIn, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    t = await ticket_service.rate(db, auth.user, number, body.rating, body.comment)
    await db.commit()
    return ok(S.ticket(t))


@router.get("/{number}/attachments/{message_id}", summary="دانلود پیوست (فقط مالک)")
async def attachment(number: str, message_id: int, auth: Auth = Depends(current_auth), db: AsyncSession = Depends(get_db)):
    t = await ticket_service.get_for_user(db, auth.user.id, number)
    m = await db.get(TicketMessage, message_id)
    if not m or m.ticket_id != t.id or not m.attachment_path or m.is_internal:
        raise NotFound("فایل یافت نشد.")
    return await _file(m, db)


async def _file(m: TicketMessage, db: AsyncSession):
    base = os.path.realpath(settings.UPLOAD_DIR)
    path = os.path.realpath(os.path.join(base, m.attachment_path))
    if path.startswith(base + os.sep) and os.path.isfile(path):
        return FileResponse(path, media_type=m.attachment_mime or "application/octet-stream", filename=m.attachment_name,
                            headers={"X-Content-Type-Options": "nosniff"})
    # disk is ephemeral on the current host: fall back to the stored_files copy
    subdir, _, name = (m.attachment_path or "").partition("/")
    row = await file_store.fetch(db, subdir, name) if subdir and name else None
    if not row:
        raise NotFound("فایل یافت نشد.")
    return Response(content=row.data, media_type=m.attachment_mime or row.mime,
                    headers={"X-Content-Type-Options": "nosniff",
                             "Content-Disposition": f'attachment; filename="{m.attachment_name or name}"'})
