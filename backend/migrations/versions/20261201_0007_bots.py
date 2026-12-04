"""Durable messenger runtime and mutation receipts.
Revision ID: 0007
Revises: 0006
"""
import sqlalchemy as sa
from alembic import op
revision = "0007"
down_revision = "0006"
branch_labels = depends_on = None

def created():
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)

def upgrade():
    op.create_table("bot_cursors", sa.Column("platform", sa.String(16), primary_key=True), sa.Column("next_id", sa.BigInteger, nullable=False))
    op.create_table("bot_conversations", sa.Column("platform", sa.String(16), primary_key=True), sa.Column("external_id", sa.String(64), primary_key=True), sa.Column("state_enc", sa.Text, nullable=False), created(), sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_table("bot_inbox", sa.Column("platform", sa.String(16), primary_key=True), sa.Column("update_id", sa.BigInteger, primary_key=True), sa.Column("payload_enc", sa.Text), sa.Column("status", sa.String(16), nullable=False, server_default="queued"), sa.Column("attempts", sa.Integer, nullable=False, server_default="0"), sa.Column("last_error", sa.String(100)), sa.Column("finished_at", sa.DateTime(timezone=True)), sa.Column("available_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()), created())
    op.create_index("ix_bot_inbox_work", "bot_inbox", ["platform", "status", "update_id"])
    op.create_table("bot_receipts", sa.Column("key", sa.String(180), primary_key=True), sa.Column("fingerprint", sa.String(64), nullable=False), sa.Column("response_enc", sa.Text, nullable=False), created())

def downgrade():
    for table in ("bot_receipts", "bot_inbox", "bot_conversations", "bot_cursors"):
        op.drop_table(table)
