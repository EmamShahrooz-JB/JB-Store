"""Durable job queue on PostgreSQL. Survives restarts; multiple workers claim jobs with SKIP LOCKED."""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Job
from app.services.common import utcnow


class RetryLater(Exception):
    def __init__(self, delay_seconds: int = 60, reason: str = "retry"):
        super().__init__(reason)
        self.delay_seconds = delay_seconds


async def enqueue(db: AsyncSession, job_type: str, payload: dict | None = None, *, delay_seconds: int = 0,
                  run_at: datetime | None = None, unique_key: str | None = None, max_attempts: int = 8) -> None:
    stmt = insert(Job).values(type=job_type, payload=payload or {}, status="queued", attempts=0,
                              max_attempts=max_attempts, run_at=run_at or (utcnow() + timedelta(seconds=delay_seconds)),
                              unique_key=unique_key)
    if unique_key:
        stmt = stmt.on_conflict_do_nothing(index_elements=["unique_key"])
    await db.execute(stmt)


CLAIM_SQL = text("""
UPDATE jobs SET status='running', locked_at=now(), locked_by=:worker, attempts=attempts+1
WHERE id = (
  SELECT id FROM jobs WHERE status='queued' AND run_at <= now()
  ORDER BY run_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
) RETURNING id, type, payload, attempts, max_attempts
""")

RECOVER_SQL = text("""
UPDATE jobs SET status='queued', locked_at=NULL, locked_by=NULL
WHERE status='running' AND locked_at < now() - interval '10 minutes'
""")


def backoff(attempt: int) -> int:
    return min(15 * (2 ** max(attempt - 1, 0)), 1800)
