"""Background worker + scheduler.

* Claims jobs from the Postgres queue (fulfillment, provider polling) with SKIP LOCKED.
* Runs periodic tasks: notifications dispatch, payment reconciliation, order expiry, provider health/rates.
* Writes a heartbeat to Redis for /health."""
from __future__ import annotations

import asyncio
import logging
import os
import signal
import socket
import time
from datetime import timedelta

from sqlalchemy import text, update

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.logging import log_event, setup_logging
from app.core.redis import get_redis
from app.models import Job
from app.services import engagement, fulfillment, jobs, marketing, notifications, orders, payments, provider_sync
from app.services.common import utcnow
from app.services import email_verification

setup_logging()
logger = logging.getLogger("worker")
WORKER_ID = f"{socket.gethostname()}:{os.getpid()}"

HANDLERS = {
    "fulfill_order": lambda db, p: fulfillment.process_order(db, int(p["order_id"])),
    "check_provider_order": lambda db, p: fulfillment.poll_order(db, int(p["order_id"])),
    "broadcast": lambda db, p: marketing.process_broadcast(db, int(p["broadcast_id"])),
}

PERIODIC = [  # (name, interval seconds)
    ("notifications", 5),
    ("email_verifications", 5),
    ("payments_reconcile", 60),
    ("orders_expire", 60),
    ("provider_health", 600),
    ("provider_rates", 1800),
    ("recover_jobs", 120),
    ("stock_alerts", 120),
]

_stop = asyncio.Event()


async def run_job() -> bool:
    async with SessionLocal() as db:
        row = (await db.execute(jobs.CLAIM_SQL, {"worker": WORKER_ID})).first()
        await db.commit()
    if not row:
        return False
    job_id, job_type, payload, attempts, max_attempts = row
    handler = HANDLERS.get(job_type)
    async with SessionLocal() as db:
        try:
            if handler is None:
                raise RuntimeError(f"unknown job type {job_type}")
            await handler(db, payload)
            await db.commit()
            await db.execute(update(Job).where(Job.id == job_id).values(status="done", finished_at=utcnow(), unique_key=None, last_error=None))
            await db.commit()
            log_event(logger, "job done", id=job_id, type=job_type)
        except jobs.RetryLater as exc:
            await db.commit()  # keep progress (attempt counters, events)
            await db.execute(update(Job).where(Job.id == job_id).values(status="queued", run_at=utcnow() + timedelta(seconds=exc.delay_seconds),
                                                                         last_error=str(exc)[:500], locked_at=None, locked_by=None,
                                                                         attempts=Job.attempts - 1 if attempts > 1 else Job.attempts))
            await db.commit()
        except Exception as exc:  # noqa: BLE001
            await db.rollback()
            final = attempts >= max_attempts
            await db.execute(update(Job).where(Job.id == job_id).values(
                status="failed" if final else "queued", last_error=f"{exc.__class__.__name__}: {exc}"[:1000],
                run_at=utcnow() + timedelta(seconds=jobs.backoff(attempts)), locked_at=None, locked_by=None,
                unique_key=None if final else Job.unique_key, finished_at=utcnow() if final else None))
            await db.commit()
            logger.exception("job failed", extra={"extra_data": {"id": job_id, "type": job_type, "final": final}})
    return True


async def periodic(name: str) -> None:
    async with SessionLocal() as db:
        if name == "email_verifications":
            await email_verification.dispatch_pending(db)
        elif name == "notifications":
            await notifications.dispatch_pending(db)
        elif name == "payments_reconcile":
            await payments.reconcile_pending(db)
        elif name == "orders_expire":
            await orders.expire_stale(db)
        elif name == "provider_health":
            if settings.irmarket_enabled:
                await provider_sync.check_provider(db, "irmarket")
        elif name == "provider_rates":
            if settings.irmarket_enabled:
                try:
                    await provider_sync.sync_rates(db, "irmarket")
                except Exception:  # noqa: BLE001
                    logger.warning("rate sync failed")
        elif name == "stock_alerts":
            await engagement.dispatch_stock_alerts(db)
        elif name == "recover_jobs":
            await db.execute(jobs.RECOVER_SQL)
        await db.commit()


async def scheduler() -> None:
    last: dict[str, float] = {}
    while not _stop.is_set():
        now = time.time()
        try:
            await get_redis().set("heartbeat:worker", str(now), ex=300)
        except Exception:  # noqa: BLE001
            pass
        for name, interval in PERIODIC:
            if now - last.get(name, 0) >= interval:
                last[name] = now
                try:
                    await periodic(name)
                except Exception:  # noqa: BLE001
                    logger.exception("periodic task failed", extra={"extra_data": {"task": name}})
        try:
            await asyncio.wait_for(_stop.wait(), 2)
        except asyncio.TimeoutError:
            pass


async def job_loop() -> None:
    while not _stop.is_set():
        try:
            busy = await run_job()
        except Exception:  # noqa: BLE001
            logger.exception("job loop error")
            busy = False
        if not busy:
            try:
                await asyncio.wait_for(_stop.wait(), settings.WORKER_POLL_SECONDS)
            except asyncio.TimeoutError:
                pass


async def main() -> None:
    from app.services.email_delivery import log_configuration
    log_configuration()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, _stop.set)
    log_event(logger, "worker started", id=WORKER_ID)
    async with SessionLocal() as db:
        await db.execute(text("SELECT 1"))
    await asyncio.gather(scheduler(), job_loop(), job_loop())
    log_event(logger, "worker stopped")


if __name__ == "__main__":
    asyncio.run(main())
