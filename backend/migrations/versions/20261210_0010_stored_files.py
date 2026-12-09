"""durable uploads

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-10

Uploaded images used to live only under UPLOAD_DIR, which is ephemeral on the
current host — every deploy silently dropped product images. Mirror them in
Postgres so /uploads can serve them after a restart.
"""
from alembic import op
import sqlalchemy as sa

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "stored_files",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("subdir", sa.String(length=24), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("mime", sa.String(length=64), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stored_files")),
        sa.UniqueConstraint("subdir", "name", name="uq_stored_file_path"),
    )
    op.create_index(op.f("ix_stored_files_subdir"), "stored_files", ["subdir"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_stored_files_subdir"), table_name="stored_files")
    op.drop_table("stored_files")
