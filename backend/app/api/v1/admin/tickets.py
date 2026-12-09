from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Auth, require_perm
from app.api.responses import ok, page_meta
from app.api.v1.admin.common import log
from app.api.v1.tickets import _file
from app.core.database import get_db
from app.core.errors import NotFound
from app.models import Ticket, TicketMessage, User
from app.schemas import serializers as S
from app.services import ai, tickets as ticket_service
from app.services.uploads import save_upload

router = APIRouter()
PERM = require_perm("tickets.manage")


async def _get(db, number: str) -> Ticket:
    t = (await db.execute(select(Ticket).where(Ticket.number == number))).scalar_one_or_none()
    if not t:
        raise NotFound("تیکت یافت نشد.")
    return t


@router.get("/tickets")
async def list_tickets(auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db), status: str | None = None,
                       priority: str | None = None, q: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    stmt = select(Ticket, User.phone).join(User, User.id == Ticket.user_id)
    if status:
        stmt = stmt.where(Ticket.status == status)
    if priority:
        stmt = stmt.where(Ticket.priority == priority)
    if q:
        stmt = stmt.where((Ticket.number.ilike(f"%{q}%")) | (Ticket.subject.ilike(f"%{q}%")) | (User.phone.ilike(f"%{q}%")))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(Ticket.updated_at.desc()).offset((page - 1) * page_size).limit(page_size))).all()
    return ok([{**S.ticket(t), "user_phone": phone, "ai_category": t.ai_category} for t, phone in rows], page_meta(page, page_size, total))


@router.get("/tickets/{number}")
async def ticket_detail(number: str, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    t = await _get(db, number)
    user = await db.get(User, t.user_id)
    msgs = await ticket_service.messages(db, t.id, include_internal=True)
    return ok({**S.ticket(t), "user": {"id": user.id, "phone": user.phone, "full_name": user.full_name},
               "ai_category": t.ai_category, "ai_summary": t.ai_summary, "rating_comment": t.rating_comment,
               "messages": [S.ticket_message(m) for m in msgs]})


@router.post("/tickets/{number}/reply")
async def reply(number: str, request: Request, body: str = Form(max_length=5000), internal: bool = Form(False),
                attachment: UploadFile | None = File(None), auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    t = await _get(db, number)
    att = await save_upload(attachment, "tickets", db=db) if attachment and attachment.filename else None
    await ticket_service.staff_reply(db, auth.user, t, body, internal, att)
    await log(db, request, auth, "ticket.reply", "ticket", number, None, {"internal": internal})
    await db.commit()
    return ok(S.ticket(t))


class StatusIn(BaseModel):
    status: str = Field(pattern="^(open|waiting|answered|closed)$")
    priority: str | None = Field(default=None, pattern="^(low|normal|high|urgent)$")


@router.post("/tickets/{number}/status")
async def set_status(number: str, body: StatusIn, request: Request, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    t = await _get(db, number)
    before = {"status": t.status, "priority": t.priority}
    if body.status == "closed":
        await ticket_service.close(db, t)
    else:
        t.status, t.closed_at = body.status, None
    if body.priority:
        t.priority = body.priority
    await log(db, request, auth, "ticket.status", "ticket", number, before, body.model_dump())
    await db.commit()
    return ok(S.ticket(t))


@router.post("/tickets/{number}/ai-summary", summary="خلاصه‌سازی مکالمه با هوش مصنوعی")
async def summarize(number: str, auth: Auth = Depends(require_perm("tickets.manage", "ai.use")), db: AsyncSession = Depends(get_db)):
    t = await _get(db, number)
    msgs = await ticket_service.messages(db, t.id, include_internal=False)
    t.ai_summary = await ai.summarize_conversation([f"{m.sender_type}: {m.body}" for m in msgs])
    await db.commit()
    return ok({"summary": t.ai_summary})


@router.get("/tickets/{number}/attachments/{message_id}")
async def attachment(number: str, message_id: int, auth: Auth = Depends(PERM), db: AsyncSession = Depends(get_db)):
    t = await _get(db, number)
    m = await db.get(TicketMessage, message_id)
    if not m or m.ticket_id != t.id or not m.attachment_path:
        raise NotFound("فایل یافت نشد.")
    return await _file(m, db)
