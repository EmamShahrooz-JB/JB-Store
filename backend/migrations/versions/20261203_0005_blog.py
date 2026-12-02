"""Blog (categories, authors, posts) + content.manage permission + default blog categories.

Revision ID: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def TS():
    return [sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)]


def upgrade() -> None:
    op.create_table(
        "blog_categories",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("slug", sa.String(80), nullable=False, unique=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("description", sa.String(400)),
        sa.Column("sort_order", sa.Integer, nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default="true"),
        *TS(),
    )
    op.create_table(
        "blog_authors",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("slug", sa.String(80), nullable=False, unique=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("bio", sa.String(600)),
        sa.Column("avatar_url", sa.String(500)),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("users.id", ondelete="SET NULL"), unique=True),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default="true"),
        *TS(),
    )
    op.create_table(
        "blog_posts",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("slug", sa.String(160), nullable=False, unique=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("excerpt", sa.String(500)),
        sa.Column("body", sa.Text, nullable=False, server_default=""),
        sa.Column("cover_url", sa.String(500)),
        sa.Column("video_url", sa.String(500)),
        sa.Column("category_id", sa.BigInteger, sa.ForeignKey("blog_categories.id", ondelete="SET NULL"), index=True),
        sa.Column("author_id", sa.BigInteger, sa.ForeignKey("blog_authors.id", ondelete="SET NULL"), index=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="draft"),
        sa.Column("published_at", sa.DateTime(timezone=True)),
        sa.Column("is_featured", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("tags", JSONB, nullable=False, server_default="[]"),
        sa.Column("product_ids", JSONB, nullable=False, server_default="[]"),
        sa.Column("reading_minutes", sa.Integer, nullable=False, server_default="1"),
        sa.Column("views", sa.Integer, nullable=False, server_default="0"),
        sa.Column("seo_title", sa.String(200)),
        sa.Column("seo_description", sa.String(320)),
        sa.Column("created_by", sa.BigInteger, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        *TS(),
        sa.CheckConstraint("status IN ('draft','published','archived')", name=op.f("ck_blog_posts_status_valid")),
    )
    op.create_index("ix_blog_posts_public", "blog_posts", ["status", "published_at"])

    # Structural (not demo) data: the magazine sections agreed in docs/PAGES_AUDIT.md.
    op.execute("""INSERT INTO blog_categories (slug, name, description, sort_order) VALUES
        ('buying-guide', 'راهنمای خرید', 'راهنمای انتخاب و خرید درست محصولات و خدمات دیجیتال', 1),
        ('tutorials', 'آموزش', 'آموزش قدم‌به‌قدم استفاده از گیفت‌کارت‌ها، اشتراک‌ها و سرویس‌ها', 2),
        ('news', 'اخبار', 'تازه‌های دنیای محصولات دیجیتال و اطلاعیه‌های فروشگاه', 3),
        ('reviews', 'نقد و بررسی', 'بررسی و مقایسهٔ سرویس‌ها و محصولات', 4),
        ('videos', 'ویدیو', 'آموزش‌ها و معرفی‌های ویدیویی', 5)
        ON CONFLICT (slug) DO NOTHING""")
    op.execute("INSERT INTO permissions (code, name) VALUES ('content.manage', 'مدیریت وبلاگ و محتوای فروشگاه') ON CONFLICT (code) DO NOTHING")
    op.execute("INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p "
               "WHERE p.code = 'content.manage' AND r.code IN ('owner', 'admin') ON CONFLICT DO NOTHING")


def downgrade() -> None:
    op.execute("DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'content.manage')")
    op.execute("DELETE FROM permissions WHERE code = 'content.manage'")
    for t in ("blog_posts", "blog_authors", "blog_categories"):
        op.drop_table(t)
