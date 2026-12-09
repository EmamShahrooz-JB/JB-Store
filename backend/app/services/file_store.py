"""Mirror uploads into the database so public images survive a redeploy.

The file system under ``settings.UPLOAD_DIR`` is fast but ephemeral on hosts
without a persistent disk (Render free, Fly machines, plain containers).  A
product image that only lives there disappears on the next deploy and the
storefront silently falls back to the generated placeholder tile — the exact
failure this module removes.

Policy: the disk stays the fast path (and keeps local dev unchanged); every
upload is also stored in ``stored_files`` and read from there when the file is
missing on disk.  Nothing in the request path has to know which copy answered.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import delete as sa_delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import log_event
from app.models.files import StoredFile

import logging

logger = logging.getLogger("api.files")


async def mirror(db: AsyncSession, subdir: str, name: str, mime: str, size: int, data: bytes) -> None:
    """Best-effort durable copy: an upload must never fail because of storage bookkeeping."""
    try:
        stmt = pg_insert(StoredFile).values(subdir=subdir, name=name, mime=mime, size=size, data=data)
        stmt = stmt.on_conflict_do_update(index_elements=["subdir", "name"],
                                          set_={"mime": mime, "size": size, "data": data})
        await db.execute(stmt)
        await db.flush()
    except SQLAlchemyError:
        logger.warning("stored_files mirror failed", extra={"extra_data": {"subdir": subdir, "name": name}})


async def fetch(db: AsyncSession, subdir: str, name: str) -> StoredFile | None:
    return (await db.execute(select(StoredFile).where(StoredFile.subdir == subdir, StoredFile.name == name))).scalar_one_or_none()


async def forget(db: AsyncSession, subdir: str, name: str) -> None:
    await db.execute(sa_delete(StoredFile).where(StoredFile.subdir == subdir, StoredFile.name == name))


async def listing(db: AsyncSession, subdir: str) -> list[tuple[datetime, str, int]]:
    """(created_at, name, size) rows for the console media library, newest first."""
    rows = (await db.execute(select(StoredFile.created_at, StoredFile.name, StoredFile.size)
                             .where(StoredFile.subdir == subdir).order_by(StoredFile.created_at.desc()))).all()
    return [(r[0] or datetime.now(timezone.utc), r[1], r[2]) for r in rows]
