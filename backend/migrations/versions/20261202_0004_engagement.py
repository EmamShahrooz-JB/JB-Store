"""Reviews & ratings, product Q&A, wishlist, back-in-stock alerts + reviews.manage permission.

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

TS = lambda: [sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)]  # noqa: E731


def upgrade() -> None:
    op.create_table(
        "product_reviews",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("product_id", sa.BigInteger, sa.ForeignKey("products.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("rating", sa.SmallInteger, nullable=False),
        sa.Column("title", sa.String(120)),
        sa.Column("body", sa.Text),
        sa.Column("verified", sa.Boolean, server_default="false", nullable=False),
        sa.Column("status", sa.String(16), server_default="pending", nullable=False),
        sa.Column("reply", sa.Text),
        sa.Column("replied_at", sa.DateTime(timezone=True)),
        sa.Column("moderated_by", sa.BigInteger, sa.ForeignKey("users.id", ondelete="SET NULL")),
        *TS(),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("user_id", "product_id", name="uq_review_user_product"),
        sa.CheckConstraint("rating BETWEEN 1 AND 5", name=op.f("ck_product_reviews_rating_range")),
    )
    op.create_index("ix_reviews_product_status", "product_reviews", ["product_id", "status"])
    op.create_table(
        "product_questions",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("product_id", sa.BigInteger, sa.ForeignKey("products.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("question", sa.String(600), nullable=False),
        sa.Column("answer", sa.Text),
        sa.Column("answered_by", sa.BigInteger, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("answered_at", sa.DateTime(timezone=True)),
        sa.Column("status", sa.String(16), server_default="pending", nullable=False),
        *TS(),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_questions_product_status", "product_questions", ["product_id", "status"])
    op.create_table(
        "wishlist_items",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("product_id", sa.BigInteger, sa.ForeignKey("products.id", ondelete="CASCADE"), nullable=False),
        *TS(),
        sa.UniqueConstraint("user_id", "product_id", name="uq_wishlist_user_product"),
    )
    op.create_table(
        "stock_alerts",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("product_id", sa.BigInteger, sa.ForeignKey("products.id", ondelete="CASCADE"), nullable=False),
        sa.Column("notified_at", sa.DateTime(timezone=True)),
        *TS(),
        sa.UniqueConstraint("user_id", "product_id", name="uq_stock_alert_user_product"),
    )
    op.create_index("ix_stock_alerts_pending", "stock_alerts", ["product_id"], postgresql_where=sa.text("notified_at IS NULL"))

    op.execute("INSERT INTO permissions (code, name) VALUES ('reviews.manage', 'مدیریت نظرات، امتیازها و پرسش‌وپاسخ محصولات') "
               "ON CONFLICT (code) DO NOTHING")
    op.execute("INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p "
               "WHERE p.code = 'reviews.manage' AND r.code IN ('owner', 'admin', 'support', 'product_operator') "
               "ON CONFLICT DO NOTHING")


def downgrade() -> None:
    op.execute("DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'reviews.manage')")
    op.execute("DELETE FROM permissions WHERE code = 'reviews.manage'")
    for t in ("stock_alerts", "wishlist_items", "product_questions", "product_reviews"):
        op.drop_table(t)
