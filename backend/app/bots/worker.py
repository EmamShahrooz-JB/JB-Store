"""Durable long-poll worker: python -m app.bots.worker telegram|bale.
One PostgreSQL advisory-lock leader per platform; no webhook deletion, dropped
pending updates, broadcasts or purchases at startup.
"""
from __future__ import annotations
import asyncio
import json
import logging
import signal
import sys
import time
from datetime import timedelta

from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert
from app.bots.api import BotError
from app.bots.controller import Controller
from app.core.config import settings
from app.core.crypto import encrypt, decrypt
from app.core.database import SessionLocal, engine
from app.core.logging import setup_logging
from app.core.redis import get_redis, close_redis
from app.models import BotConversation, BotCursor, BotInbox, BotReceipt
from app.services.common import utcnow
from app.services import messenger

log = logging.getLogger("bot")
COMMANDS = [{"command": c, "description": d} for c, d in (
    ("start", "منوی اصلی فروشگاه"), ("store", "محصولات و جستجو"), ("cart", "سبد خرید و ثبت سفارش"),
    ("orders", "پیگیری سفارش و دریافت تحویل"), ("wallet", "کیف پول و تراکنش‌ها"),
    ("tickets", "تیکت و پشتیبانی"), ("account", "حساب و اتصال به سایت"), ("link", "اتصال با کد یکبارمصرف سایت"),
    ("admin", "مدیریت با احراز هویت دومرحله‌ای"), ("cancel", "لغو مرحلهٔ جاری"),
    ("logout", "خروج از نشست ربات"), ("help", "راهنما"))]


def actor(update):
    callback = update.get("callback_query")
    message = callback.get("message", {}) if callback else update.get("message", {})
    sender = callback.get("from", {}) if callback else message.get("from", {})
    chat = message.get("chat", {})
    # Private chats only: never leak account/order/delivery data into a group.
    if chat.get("type") != "private" or not sender.get("id") or sender.get("is_bot"):
        return None
    if str(chat.get("id")) != str(sender["id"]):
        return None
    return str(sender["id"]), str(chat["id"])


async def ingest(platform, updates):
    if not isinstance(updates, list):
        raise RuntimeError("invalid updates response")
    async with SessionLocal() as db:
        cursor = await db.get(BotCursor, platform, with_for_update=True)
        if not cursor:
            cursor = BotCursor(platform=platform, next_id=0)
            db.add(cursor)
        for update in updates:
            uid = update.get("update_id")
            if not isinstance(uid, int):
                continue
            await db.execute(insert(BotInbox).values(platform=platform, update_id=uid, payload_enc=encrypt(json.dumps({"update": update}, ensure_ascii=False)), status="queued", attempts=0).on_conflict_do_nothing())
            cursor.next_id = max(cursor.next_id, uid + 1)
        # Advancing getUpdates offset is safe only after BOTH inbox rows and cursor commit.
        await db.commit()


async def process_one(platform):
    async with SessionLocal() as db:
        row = await db.scalar(select(BotInbox).where(BotInbox.platform == platform, BotInbox.status.in_(("queued", "reply")), BotInbox.available_at <= utcnow()).order_by(BotInbox.update_id).limit(1))
        if not row:
            return False
        uid, status = row.update_id, row.status
        payload = json.loads(decrypt(row.payload_enc))
    update = payload["update"]
    identity = actor(update)
    if not identity:
        async with SessionLocal() as db:
            row = await db.get(BotInbox, (platform, uid))
            row.status, row.payload_enc, row.finished_at = "ignored", None, utcnow()
            await db.commit()
        return True
    external_id, chat_id = identity
    if status == "queued":
        async with SessionLocal() as db:
            conversation = await db.get(BotConversation, (platform, external_id))
            state = json.loads(decrypt(conversation.state_enc)) if conversation else {}
        if time.time() - state.get("last_active", time.time()) > 86400:
            # Expire stale secrets/form input and callback tokens, not only the UI.
            state = {}
        controller = Controller(platform, uid, external_id, chat_id, state)
        callback = update.get("callback_query")
        if callback:
            try:
                await messenger.call(platform, "answerCallbackQuery", {"callback_query_id": callback["id"]}, timeout=8)
            except messenger.MessengerError:
                pass
        try:
            # Separate from commerce limits: strict failure if Redis is unavailable.
            from app.core.ratelimit import hit
            await hit(f"bot:in:{platform}:{external_id}", 40, 60, strict=True)
            await controller.handle(update)
        except BotError as exc:
            controller.say(str(exc), [[("منوی اصلی", ["home"])]])
        except Exception as exc:
            # Never log update bodies/contact numbers/TOTP codes or token URLs.
            log.error("bot handler failed", extra={"extra_data": {"platform": platform, "update_id": uid, "type": type(exc).__name__}})
            controller.say("پردازش کامل نشد. اگر عملیاتی ثبت کرده‌اید، ابتدا وضعیت را بررسی کنید. برای شروع مجدد /start را بزنید.")
        state["last_active"] = time.time()
        async with SessionLocal() as db:
            await db.execute(insert(BotConversation).values(platform=platform, external_id=external_id, state_enc=encrypt(json.dumps(state, ensure_ascii=False))).on_conflict_do_update(index_elements=["platform", "external_id"], set_={"state_enc": encrypt(json.dumps(state, ensure_ascii=False)), "updated_at": utcnow()}))
            row = await db.get(BotInbox, (platform, uid))
            payload = {"update": {"message": {"from": {"id": external_id}, "chat": {"id": chat_id, "type": "private"}}}, "outbox": controller.outbox}
            row.payload_enc, row.status = encrypt(json.dumps(payload, ensure_ascii=False)), "reply"
            await db.commit()
    # Reply retry is separate from business processing. A crash after a provider
    # accepted a message may duplicate the reply, but cannot replay a mutation.
    while payload.get("outbox"):
        item = payload["outbox"][0]
        try:
            if "binary" in item:
                import base64
                await messenger.send_document(platform, chat_id, base64.b64decode(item["binary"]), item["name"], item["mime"])
            else:
                await messenger.send_message(platform, chat_id, item["text"], item.get("reply_markup"))
        except messenger.MessengerError as exc:
            async with SessionLocal() as db:
                row = await db.get(BotInbox, (platform, uid))
                row.attempts += 1
                row.last_error = f"provider:{exc.code}"
                row.available_at = utcnow() + timedelta(seconds=max(exc.retry_after, min(300, 2 ** row.attempts)))
                # Permanent errors/deactivated private chats do not poison the queue.
                if exc.code in (400, 403, 404) or row.attempts >= 8:
                    row.status, row.payload_enc, row.finished_at = "failed", None, utcnow()
                await db.commit()
            return True
        payload["outbox"].pop(0)
        async with SessionLocal() as db:
            row = await db.get(BotInbox, (platform, uid))
            row.payload_enc = encrypt(json.dumps(payload, ensure_ascii=False))
            await db.commit()
    async with SessionLocal() as db:
        row = await db.get(BotInbox, (platform, uid))
        row.status, row.payload_enc, row.finished_at = "done", None, utcnow()
        await db.commit()
    return True


async def poll(platform, stop):
    delay = 1
    while not stop.is_set():
        try:
            async with SessionLocal() as db:
                cursor = await db.get(BotCursor, platform)
                offset = cursor.next_id if cursor else 0
            payload = {"offset": offset, "limit": 100, "timeout": settings.BOT_POLL_SECONDS}
            if platform == "telegram":
                payload["allowed_updates"] = ["message", "callback_query"]
            # Bale documents only offset/limit/timeout. Ignore unsupported update
            # kinds locally rather than assume Telegram-only parameters work.
            updates = await messenger.call(platform, "getUpdates", payload, timeout=settings.BOT_POLL_SECONDS + 15)
            await ingest(platform, updates)
            await get_redis().set(f"bot:last_poll:{platform}", str(time.time()), ex=120)
            delay = 1
        except messenger.MessengerError as exc:
            if exc.code in (401, 409):
                raise RuntimeError(f"{platform} polling conflict or invalid credentials") from None
            log.warning("provider poll unavailable", extra={"extra_data": {"platform": platform, "code": exc.code}})
            await asyncio.sleep(max(delay, exc.retry_after))
            delay = min(delay * 2, 60)


async def consume(platform, stop):
    while not stop.is_set():
        if not await process_one(platform):
            await asyncio.sleep(0.4)


async def heartbeat(platform, connection, stop, leader_pid):
    last_cleanup = 0
    while not stop.is_set():
        # The dedicated DB connection owns the process-wide advisory lock.
        if await connection.scalar(text("SELECT pg_backend_pid()")) != leader_pid:
            raise RuntimeError("poller lost its advisory-lock connection")
        last_poll = await get_redis().get(f"bot:last_poll:{platform}")
        if last_poll and time.time() - float(last_poll) < 90:
            await get_redis().set(f"heartbeat:{platform}_bot", str(time.time()), ex=120)
        if time.time() - last_cleanup > 3600:
            async with SessionLocal() as db:
                # Receipts are removed only with their terminal inbox record, never
                # while an unresolved/crashed mutation may still be recovered.
                await db.execute(text("DELETE FROM bot_receipts r USING bot_inbox i WHERE split_part(r.key, ':', 1) = i.platform AND split_part(r.key, ':', 2) = i.update_id::text AND i.finished_at < now() - interval '7 days'"))
                await db.execute(delete(BotInbox).where(BotInbox.finished_at < utcnow() - timedelta(days=7)))
                await db.execute(delete(BotConversation).where(BotConversation.updated_at < utcnow() - timedelta(days=1)))
                await db.commit()
            last_cleanup = time.time()
        await asyncio.sleep(20)


async def run(platform):
    if platform not in ("telegram", "bale"):
        raise RuntimeError("platform must be telegram or bale")
    if not settings.BOTS_ENABLED or not settings.BOT_INTERNAL_TOKEN:
        raise RuntimeError("bots explicitly disabled or internal credential missing")
    stop = asyncio.Event()
    for signum in (signal.SIGTERM, signal.SIGINT):
        asyncio.get_running_loop().add_signal_handler(signum, stop.set)
    lock = 880001 if platform == "telegram" else 880002
    async with engine.connect() as conn:
        await conn.execution_options(isolation_level="AUTOCOMMIT")
        if not await conn.scalar(text("SELECT pg_try_advisory_lock(:key)"), {"key": lock}):
            raise RuntimeError(f"{platform} already has an active poller")
        leader_pid = await conn.scalar(text("SELECT pg_backend_pid()"))
        try:
            me = await messenger.get_me(platform)
            webhook = await messenger.call(platform, "getWebhookInfo")
            if webhook.get("url"):
                raise RuntimeError("existing webhook must be explicitly removed by the operator before polling")
            # Bale supports a single global list; send sequentially with no scope/language_code.
            await messenger.call(platform, "setMyCommands", {"commands": COMMANDS})
            log.info("bot ready", extra={"extra_data": {"platform": platform, "username": me.get("username")}})
            tasks = [asyncio.create_task(fn(platform, stop)) for fn in (poll, consume)]
            tasks += [asyncio.create_task(heartbeat(platform, conn, stop, leader_pid)), asyncio.create_task(stop.wait())]
            try:
                done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    task.result()
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
                await get_redis().delete(f"heartbeat:{platform}_bot")
        finally:
            await conn.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": lock})
    await close_redis()
    await engine.dispose()


if __name__ == "__main__":
    setup_logging()
    try:
        asyncio.run(run(sys.argv[1] if len(sys.argv) > 1 else ""))
    except Exception as exc:
        log.error("bot stopped", extra={"extra_data": {"type": type(exc).__name__}})
        sys.exit(1)
