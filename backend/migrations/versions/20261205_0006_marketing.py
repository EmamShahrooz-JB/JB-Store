"""Phase 3: brands, campaigns, public coupons, refund requests, broadcasts, daily analytics + notifications.send.

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def TS():
    return [sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)]


def upgrade() -> None:
    op.create_table(
        "brands",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("slug", sa.String(80), nullable=False, unique=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("name_en", sa.String(80)),
        sa.Column("description", sa.Text),
        sa.Column("logo_url", sa.String(500)),
        sa.Column("sort_order", sa.Integer, nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default="true"),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        *TS(),
    )
    op.add_column("products", sa.Column("brand_id", sa.BigInteger, sa.ForeignKey("brands.id", ondelete="SET NULL")))
    op.create_index("ix_products_brand_id", "products", ["brand_id"])
    op.add_column("coupons", sa.Column("is_public", sa.Boolean, nullable=False, server_default="false"))

    op.create_table(
        "campaigns",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("slug", sa.String(80), nullable=False, unique=True),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("subtitle", sa.String(300)),
        sa.Column("description", sa.Text),
        sa.Column("banner_url", sa.String(500)),
        sa.Column("accent", sa.String(16), nullable=False, server_default="brand"),
        sa.Column("starts_at", sa.DateTime(timezone=True)),
        sa.Column("ends_at", sa.DateTime(timezone=True)),
        sa.Column("product_ids", JSONB, nullable=False, server_default="[]"),
        sa.Column("category_ids", JSONB, nullable=False, server_default="[]"),
        sa.Column("coupon_code", sa.String(40)),
        sa.Column("show_on_home", sa.Boolean, nullable=False, server_default="true"),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default="true"),
        sa.Column("sort_order", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_by", sa.BigInteger, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        *TS(),
        sa.CheckConstraint("ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at", name=op.f("ck_campaigns_dates_valid")),
    )

    op.create_table(
        "refund_requests",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("number", sa.String(20), nullable=False, unique=True),
        sa.Column("order_id", sa.BigInteger, sa.ForeignKey("orders.id", ondelete="RESTRICT"), nullable=False, index=True),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True),
        sa.Column("reason", sa.String(24), nullable=False),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("admin_note", sa.Text),
        sa.Column("resolved_by", sa.BigInteger, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("resolved_at", sa.DateTime(timezone=True)),
        sa.Column("refund_id", sa.BigInteger, sa.ForeignKey("refunds.id", ondelete="SET NULL")),
        *TS(),
        sa.CheckConstraint("status IN ('pending','approved','rejected','cancelled')", name=op.f("ck_refund_requests_status_valid")),
    )
    op.create_index("ix_refund_requests_status", "refund_requests", ["status", "created_at"])
    # at most one open request per order (enforced by the DB, not only the API)
    op.create_index("uq_refund_requests_open_order", "refund_requests", ["order_id"], unique=True,
                    postgresql_where=sa.text("status = 'pending'"))

    op.create_table(
        "broadcasts",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("link", sa.String(300)),
        sa.Column("audience", sa.String(16), nullable=False),
        sa.Column("audience_params", JSONB, nullable=False, server_default="{}"),
        sa.Column("channels", JSONB, nullable=False, server_default="[]"),
        sa.Column("status", sa.String(16), nullable=False, server_default="queued"),
        sa.Column("total", sa.Integer, nullable=False, server_default="0"),
        sa.Column("sent", sa.Integer, nullable=False, server_default="0"),
        sa.Column("cursor", sa.Integer, nullable=False, server_default="0"),
        sa.Column("last_error", sa.Text),
        sa.Column("created_by", sa.BigInteger, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        *TS(),
    )

    op.create_table(
        "analytics_daily",
        sa.Column("day", sa.Date, primary_key=True),
        sa.Column("metric", sa.String(24), primary_key=True),
        sa.Column("key", sa.String(120), primary_key=True),
        sa.Column("count", sa.Integer, nullable=False, server_default="0"),
    )

    op.execute("INSERT INTO permissions (code, name) VALUES ('notifications.send', 'ارسال اعلان همگانی') ON CONFLICT (code) DO NOTHING")
    op.execute("INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p "
               "WHERE p.code = 'notifications.send' AND r.code IN ('owner', 'admin') ON CONFLICT DO NOTHING")


def downgrade() -> None:
    op.execute("DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'notifications.send')")
    op.execute("DELETE FROM permissions WHERE code = 'notifications.send'")
    for t in ("analytics_daily", "broadcasts", "refund_requests", "campaigns"):
        op.drop_table(t)
    op.drop_column("coupons", "is_public")
    op.drop_index("ix_products_brand_id", table_name="products")
    op.drop_column("products", "brand_id")
    op.drop_table("brands")
