"""Gmail SMTP durable receipts and email OTP on existing proof outbox.
Revision ID: 0009; Revises: 0008.
"""
import sqlalchemy as sa
from alembic import op
revision = "0009"
down_revision = "0008"
branch_labels = depends_on = None


def upgrade():
    op.add_column("email_verifications", sa.Column("code_hash", sa.String(64)))
    op.add_column("email_verifications", sa.Column("code_attempts", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("notifications", sa.Column("email_to", sa.String(255)))
    op.create_table("email_delivery_receipts",
        sa.Column("key", sa.String(160), primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("message_id", sa.String(128)),
        sa.Column("last_error", sa.String(64)),
        sa.Column("next_attempt_at", sa.DateTime(timezone=True)),
        sa.Column("sent_at", sa.DateTime(timezone=True)))


def downgrade():
    op.drop_table("email_delivery_receipts")
    op.drop_column("notifications", "email_to")
    for name in ("code_attempts", "code_hash"):
        op.drop_column("email_verifications", name)
