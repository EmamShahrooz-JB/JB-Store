"""Durable polling inbox, encrypted conversations, and transactional mutation receipts."""
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Integer, String, Text, Index, func
from sqlalchemy.orm import Mapped, mapped_column
from app.models.base import Base, CreatedMixin, TimestampMixin


class BotCursor(Base):
    __tablename__ = "bot_cursors"
    platform: Mapped[str] = mapped_column(String(16), primary_key=True)
    next_id: Mapped[int] = mapped_column(BigInteger, default=0)


class BotConversation(TimestampMixin, Base):
    __tablename__ = "bot_conversations"
    platform: Mapped[str] = mapped_column(String(16), primary_key=True)
    external_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    state_enc: Mapped[str] = mapped_column(Text)


class BotInbox(CreatedMixin, Base):
    __tablename__ = "bot_inbox"
    __table_args__ = (Index("ix_bot_inbox_work", "platform", "status", "update_id"),)
    platform: Mapped[str] = mapped_column(String(16), primary_key=True)
    update_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    payload_enc: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), default="queued", server_default="queued")
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    last_error: Mapped[str | None] = mapped_column(String(100))
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class BotReceipt(CreatedMixin, Base):
    __tablename__ = "bot_receipts"
    key: Mapped[str] = mapped_column(String(180), primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    response_enc: Mapped[str] = mapped_column(Text)
