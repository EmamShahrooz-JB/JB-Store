"""Multi-channel notifications with persistent status + retry (dispatched by the worker)."""
from __future__ import annotations

import logging
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models import Notification, User, UserIdentity
from app.services import email_delivery, messenger, sms
from app.services.common import utcnow

logger = logging.getLogger("notifications")
MAX_ATTEMPTS = 5


async def notify(db: AsyncSession, user_id: int, event: str, title: str, body: str, link: str | None = None,
                 channels: tuple[str, ...] = ("inapp", "telegram", "bale", "email", "sms")) -> None:
    now = utcnow()
    if "inapp" in channels:
        db.add(Notification(user_id=user_id, channel="inapp", event=event, title=title, body=body, link=link,
                            status="sent", sent_at=now))
    identities = (await db.execute(select(UserIdentity).where(UserIdentity.user_id == user_id))).scalars().all()
    for ident in identities:
        if ident.platform in channels and ident.chat_id:
            db.add(Notification(user_id=user_id, channel=ident.platform, event=event, title=title, body=body,
                                link=link, status="pending", next_attempt_at=now))
    if "email" in channels and settings.email_enabled:
        user = await db.get(User, user_id)
        if user and user.email and user.email_verified_at:
            db.add(Notification(user_id=user_id, channel="email", event=event, title=title, body=body, link=link,
                                status="pending", next_attempt_at=now, email_to=user.email))
    # SMS costs credit per message: opt-in (SMS_NOTIFICATIONS_ENABLED) and only for whitelisted events
    if "sms" in channels and sms.notifications_available() and event in sms.notify_events():
        user = await db.get(User, user_id)
        if user and user.phone:
            db.add(Notification(user_id=user_id, channel="sms", event=event, title=title, body=body, link=link,
                                status="pending", next_attempt_at=now))
    await db.flush()


async def dispatch_pending(db: AsyncSession, limit: int = 50) -> int:
    rows = (await db.execute(
        select(Notification).where(Notification.status == "pending", Notification.next_attempt_at <= utcnow())
        .order_by(Notification.id).limit(limit).with_for_update(skip_locked=True)
    )).scalars().all()
    for n in rows:
        n.attempts += 1
        try:
            text = f"{n.title}\n\n{n.body}"
            if n.link:
                text += f"\n{settings.SITE_URL.rstrip('/')}{n.link}"
            if n.channel in ("telegram", "bale"):
                ident = (await db.execute(select(UserIdentity).where(
                    UserIdentity.user_id == n.user_id, UserIdentity.platform == n.channel))).scalars().first()
                if not ident or not ident.chat_id:
                    n.status, n.last_error = "skipped", "no linked chat"
                    continue
                await messenger.send_message(n.channel, ident.chat_id, text)
            elif n.channel == "email":
                # Hold the same user lock as set_email while validating/sending the snapshot destination.
                user = (await db.execute(select(User).where(User.id == n.user_id).with_for_update(skip_locked=True)
                                         .execution_options(populate_existing=True))).scalar_one_or_none()
                if not user:
                    n.attempts -= 1
                    continue
                if not (settings.email_enabled and user.status == "active" and user.email and user.email_verified_at):
                    n.status, n.last_error = "skipped", "email disabled"
                    continue
                if n.email_to and n.email_to != user.email:
                    n.status, n.last_error = "skipped", "email_changed"
                    continue
                from app.services.email_templates import notice
                plain, html = notice(n.title, n.body, link=n.link, event=n.event)
                await email_delivery.send(user.email, n.title, plain, html, delivery_key=f"notification:{n.id}")
            elif n.channel == "sms":
                user = await db.get(User, n.user_id)
                if not (user and user.phone and sms.notifications_available()):
                    n.status, n.last_error = "skipped", "sms disabled or no phone"
                    continue
                try:
                    await sms.send_notification(user.phone, n.title, n.body)
                except sms.SmsUncertain as exc:
                    # possibly delivered and charged — never resend automatically (avoid duplicates)
                    n.status, n.sent_at, n.last_error = "sent", utcnow(), f"uncertain: {exc}"[:500]
                    continue
                except sms.SmsError as exc:
                    if not exc.retryable:
                        n.status, n.last_error = ("skipped" if isinstance(exc, sms.SmsDisabled) else "failed"), str(exc)[:500]
                        logger.warning("notification send failed", extra={"extra_data": {"id": n.id, "channel": n.channel, "code": exc.code}})
                        continue
                    raise
            n.status, n.sent_at, n.last_error = "sent", utcnow(), None
        except email_delivery.EmailDeliveryError as exc:
            n.last_error = exc.code
            if exc.uncertain:
                n.status = "uncertain"
            elif not exc.retryable or n.attempts >= MAX_ATTEMPTS:
                n.status = "failed"
            else:
                n.next_attempt_at = utcnow() + timedelta(seconds=max(exc.retry_after, 30 * 2 ** n.attempts))
        except messenger.MessengerDisabled as exc:
            n.status, n.last_error = "skipped", str(exc)[:500]
        except Exception as exc:  # noqa: BLE001
            n.last_error = "email_internal" if n.channel == "email" else str(exc)[:500]
            if n.attempts >= MAX_ATTEMPTS:
                n.status = "failed"
            else:
                n.next_attempt_at = utcnow() + timedelta(seconds=30 * 2 ** n.attempts)
            logger.warning("notification send failed", extra={"extra_data": {"id": n.id, "channel": n.channel}})
    await db.flush()
    return len(rows)
