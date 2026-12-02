"""append-only triggers for financial tables + RBAC/settings seed

Revision ID: 0002
Revises: 0001
"""
import json

import sqlalchemy as sa
from alembic import op

from app.core.permissions import PERMISSIONS, ROLES

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

IMMUTABLE = ["wallet_transactions", "ledger_entries", "admin_audit_logs", "loyalty_transactions", "payment_events", "order_events"]

DEFAULT_SETTINGS = {
    "pricing": {"default_profit_percent": "15", "global_fee_toman": "0", "tax_percent": "0", "rounding_step_toman": "1000"},
    "loyalty": {
        "enabled": True, "points_per_10000_toman": 1, "point_value_toman": "100", "min_redeem_points": 50,
        "max_redeem_percent": "30",
        "tiers": [
            {"code": "normal", "name": "عادی", "min_points": 0, "multiplier": "1"},
            {"code": "silver", "name": "نقره‌ای", "min_points": 500, "multiplier": "1.2"},
            {"code": "gold", "name": "طلایی", "min_points": 2000, "multiplier": "1.5"},
            {"code": "vip", "name": "VIP", "min_points": 6000, "multiplier": "2"},
        ],
    },
    "orders": {"auto_refund_on_failure": True, "max_fulfillment_attempts": 6},
    "affiliate": {"enabled": True, "default_commission_percent": "5", "min_payout_toman": "200000", "cookie_days": 30},
    "wallet": {"min_topup_toman": "10000", "max_topup_toman": "50000000"},
    "store": {
        "banners": [],
        "contact": {"email": "", "phone": "", "address": "", "hours": "شنبه تا پنجشنبه ۹ تا ۲۱"},
        "pages": {
            "terms": "قوانین و مقررات فروشگاه JB Store از طریق پنل مدیریت قابل ویرایش است.",
            "about": "JB Store فروشگاه آنلاین محصولات و خدمات دیجیتال است.",
        },
    },
}


def upgrade() -> None:
    op.execute(
        """
        CREATE OR REPLACE FUNCTION jb_forbid_mutation() RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
        END; $$ LANGUAGE plpgsql;
        """
    )
    for table in IMMUTABLE:
        op.execute(
            f"CREATE TRIGGER trg_{table}_immutable BEFORE UPDATE OR DELETE ON {table} "
            f"FOR EACH ROW EXECUTE FUNCTION jb_forbid_mutation();"
        )
        op.execute(
            f"CREATE TRIGGER trg_{table}_no_truncate BEFORE TRUNCATE ON {table} "
            f"FOR EACH STATEMENT EXECUTE FUNCTION jb_forbid_mutation();"
        )

    perms = sa.table("permissions", sa.column("id", sa.BigInteger), sa.column("code", sa.String), sa.column("name", sa.String))
    roles = sa.table("roles", sa.column("id", sa.BigInteger), sa.column("code", sa.String), sa.column("name", sa.String))
    op.bulk_insert(perms, [{"code": c, "name": n} for c, n in PERMISSIONS.items()])
    op.bulk_insert(roles, [{"code": c, "name": n} for c, (n, _) in ROLES.items()])
    for code, (_, plist) in ROLES.items():
        for p in plist:
            op.execute(
                f"INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p "
                f"WHERE r.code = '{code}' AND p.code = '{p}'"
            )
    settings_t = sa.table("system_settings", sa.column("key", sa.String), sa.column("value", sa.JSON))
    op.bulk_insert(settings_t, [{"key": k, "value": v} for k, v in DEFAULT_SETTINGS.items()])
    op.execute("INSERT INTO providers (code, name, is_active) VALUES ('irmarket', 'IRMarket', true)")


def downgrade() -> None:
    for table in IMMUTABLE:
        op.execute(f"DROP TRIGGER IF EXISTS trg_{table}_immutable ON {table}")
        op.execute(f"DROP TRIGGER IF EXISTS trg_{table}_no_truncate ON {table}")
    op.execute("DROP FUNCTION IF EXISTS jb_forbid_mutation()")
    op.execute("DELETE FROM providers WHERE code='irmarket'")
    op.execute("DELETE FROM system_settings")
    op.execute("DELETE FROM role_permissions")
    op.execute("DELETE FROM roles")
    op.execute("DELETE FROM permissions")
