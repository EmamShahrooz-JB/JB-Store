from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Conflict, NotFound, ValidationFailed
from app.core.ratelimit import hit
from app.models import Order, Ticket, TicketMessage, User
from app.services import ai
from app.services.common import new_ticket_number, utcnow
from app.services.notifications import notify

CATEGORIES = {"general": "عمومی", "order": "سفارش", "payment": "پرداخت", "account": "حساب کاربری", "technical": "فنی",
              "complaint": "شکایت", "suggestion": "پیشنهاد", "bug": "گزارش مشکل"}
PRIORITIES = ("low", "normal", "high", "urgent")


async def create(db: AsyncSession, user: User, subject: str, body: str, category: str = "general", priority: str = "normal",
                 channel: str = "web", order_number: str | None = None, attachment: dict | None = None) -> Ticket:
    await hit(f"ticket:create:{user.id}", 5, 3600)
    subject, body = (subject or "").strip(), (body or "").strip()
    if len(subject) < 3 or len(body) < 5:
        raise ValidationFailed("موضوع و متن تیکت را کامل وارد کنید.")
    if category not in CATEGORIES:
        category = "general"
    if priority not in PRIORITIES:
        priority = "normal"
    order_id = None
    if order_number:
        order = (await db.execute(select(Order).where(Order.number == order_number, Order.user_id == user.id))).scalar_one_or_none()
        if not order:
            raise NotFound("سفارش مرتبط یافت نشد.")
        order_id = order.id
    t = Ticket(number=new_ticket_number(), user_id=user.id, subject=subject[:200], category=category, priority=priority,
               channel=channel, order_id=order_id, status="open")
    db.add(t)
    await db.flush()
    db.add(_msg(t.id, "user", user.id, body, attachment))
    t.ai_category = await ai.classify_ticket(subject, body)
    await db.flush()
    return t


def _msg(ticket_id: int, sender_type: str, sender_id: int | None, body: str, attachment: dict | None, internal: bool = False) -> TicketMessage:
    m = TicketMessage(ticket_id=ticket_id, sender_type=sender_type, sender_id=sender_id, body=body[:5000], is_internal=internal)
    if attachment:
        m.attachment_path, m.attachment_name = attachment["path"], attachment["name"]
        m.attachment_mime, m.attachment_size = attachment["mime"], attachment["size"]
    return m


async def get_for_user(db: AsyncSession, user_id: int, number: str) -> Ticket:
    t = (await db.execute(select(Ticket).where(Ticket.number == number, Ticket.user_id == user_id))).scalar_one_or_none()
    if not t:
        raise NotFound("تیکت یافت نشد.")
    return t


async def messages(db: AsyncSession, ticket_id: int, include_internal: bool = False) -> list[TicketMessage]:
    stmt = select(TicketMessage).where(TicketMessage.ticket_id == ticket_id).order_by(TicketMessage.id)
    if not include_internal:
        stmt = stmt.where(TicketMessage.is_internal.is_(False))
    return list((await db.execute(stmt)).scalars().all())


async def user_reply(db: AsyncSession, user: User, number: str, body: str, attachment: dict | None = None) -> Ticket:
    await hit(f"ticket:reply:{user.id}", 30, 3600)
    t = await get_for_user(db, user.id, number)
    if t.status == "closed":
        raise Conflict("این تیکت بسته شده است. لطفاً تیکت جدید ثبت کنید.")
    if not body.strip():
        raise ValidationFailed("متن پیام خالی است.")
    db.add(_msg(t.id, "user", user.id, body.strip(), attachment))
    t.status = "waiting"
    t.updated_at = utcnow()
    await db.flush()
    return t


async def staff_reply(db: AsyncSession, staff: User, ticket: Ticket, body: str, internal: bool = False, attachment: dict | None = None) -> None:
    if not body.strip():
        raise ValidationFailed("متن پاسخ خالی است.")
    db.add(_msg(ticket.id, "staff", staff.id, body.strip(), attachment, internal))
    if not internal:
        ticket.status = "answered"
        ticket.assigned_to = ticket.assigned_to or staff.id
        await notify(db, ticket.user_id, "ticket_reply", "پاسخ تیکت",
                     f"به تیکت «{ticket.subject}» (شماره {ticket.number}) پاسخ داده شد.", f"/account/tickets/{ticket.number}")
    ticket.updated_at = utcnow()
    await db.flush()


async def close(db: AsyncSession, ticket: Ticket) -> None:
    ticket.status, ticket.closed_at = "closed", utcnow()


async def rate(db: AsyncSession, user: User, number: str, rating: int, comment: str | None) -> Ticket:
    t = await get_for_user(db, user.id, number)
    if t.status not in ("answered", "closed"):
        raise Conflict("امتیازدهی پس از پاسخ پشتیبانی امکان‌پذیر است.")
    if not 1 <= rating <= 5:
        raise ValidationFailed("امتیاز باید بین ۱ تا ۵ باشد.")
    t.rating, t.rating_comment = rating, (comment or "")[:500] or None
    return t
