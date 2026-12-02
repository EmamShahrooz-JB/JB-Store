"""Drop placeholder content pages seeded in 0002 so the full default pages apply (only if untouched by the owner).

Revision ID: 0003
Revises: 0002
"""
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

ABOUT = "JB Store فروشگاه آنلاین محصولات و خدمات دیجیتال است."
TERMS = "قوانین و مقررات فروشگاه JB Store از طریق پنل مدیریت قابل ویرایش است."


def upgrade() -> None:
    conn = op.get_bind()
    import sqlalchemy as sa
    conn.execute(sa.text("""
        UPDATE system_settings SET value = jsonb_set(value, '{pages}', (value->'pages') - 'about')
        WHERE key = 'store' AND value->'pages'->>'about' = :about"""), {"about": ABOUT})
    conn.execute(sa.text("""
        UPDATE system_settings SET value = jsonb_set(value, '{pages}', (value->'pages') - 'terms')
        WHERE key = 'store' AND value->'pages'->>'terms' = :terms"""), {"terms": TERMS})


def downgrade() -> None:
    pass  # content-only; nothing to restore
