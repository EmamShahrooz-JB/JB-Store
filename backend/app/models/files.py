"""Durable copies of uploaded files.

Render's free tier (and any container without a disk) wipes UPLOAD_DIR on every
deploy, so the file system alone cannot be the source of truth for product
images. Each upload is mirrored here and served from this table when the file
is no longer on disk.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Integer, LargeBinary, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, IdMixin


class StoredFile(IdMixin, Base):
    __tablename__ = "stored_files"
    __table_args__ = (UniqueConstraint("subdir", "name", name="uq_stored_file_path"),)

    subdir: Mapped[str] = mapped_column(String(24), index=True)  # products | blog | media | tickets
    name: Mapped[str] = mapped_column(String(80))
    mime: Mapped[str] = mapped_column(String(64))
    size: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
