"""Admin console API: exports, server-side price preview, product CRUD, MFA reset, money formatting."""
from __future__ import annotations

import io
from decimal import Decimal

import pytest
from openpyxl import load_workbook
from sqlalchemy import text

from app.core.database import SessionLocal
from app.core.money import plain
from tests.conftest import make_product, make_user, set_rate

def test_plain_never_uses_scientific_notation():
    # PostgreSQL SUM() over numeric can come back normalised (Decimal('6.9E+5')); str() would leak '6.9E+5' to the UI.
    assert plain(Decimal("6.9E+5")) == "690000"
    assert plain(Decimal("1.31E+6")) == "1310000"
    assert plain(Decimal("12.5")) == "12.5"
    assert plain(None) == "0"


@pytest.mark.asyncio
async def test_dashboard_money_is_plain(client):
    _, h = await make_user(roles=("owner",), balance=690000)
    d = (await client.get("/api/v1/admin/dashboard", headers=h)).json()["data"]
    for k in ("sales_today", "sales_month", "revenue_total", "profit_estimate", "wallet_liability"):
        assert "E" not in d[k] and d[k].replace(".", "").isdigit(), (k, d[k])


@pytest.mark.asyncio
async def test_exports_csv_xlsx_and_audited(client):
    owner, h = await make_user(roles=("owner",), balance=50000)
    for url in ("/api/v1/admin/orders-export?format=csv", "/api/v1/admin/users-export?format=csv", "/api/v1/admin/audit-logs?format=csv"):
        r = await client.get(url, headers=h)
        assert r.status_code == 200, url
        assert r.headers["content-type"].startswith("text/csv")
        assert r.content.startswith("\ufeff".encode())  # BOM so Excel opens Persian text correctly
    r = await client.get("/api/v1/admin/users-export?format=xlsx", headers=h)
    assert r.status_code == 200
    ws = load_workbook(io.BytesIO(r.content)).active
    assert ws.sheet_view.rightToLeft
    assert ws.cell(1, 2).value == "موبایل"
    # amounts stay numeric (summable in Excel)
    balances = [ws.cell(i, 9).value for i in range(2, ws.max_row + 1)]
    assert all(isinstance(b, int) for b in balances)
    # exports are written to the audit log
    logs = (await client.get("/api/v1/admin/audit-logs?action=users.export", headers=h)).json()["data"]
    assert any(l["admin_id"] == owner.id for l in logs)


@pytest.mark.asyncio
async def test_export_requires_permission(client):
    _, sh = await make_user(roles=("support",))
    # support may look up individual users/orders but must not bulk-export personal data
    assert (await client.get("/api/v1/admin/users-export?format=csv", headers=sh)).status_code == 403
    assert (await client.get("/api/v1/admin/orders-export?format=csv", headers=sh)).status_code == 403
    _, fh = await make_user(roles=("finance_manager",))
    assert (await client.get("/api/v1/admin/orders-export?format=csv", headers=fh)).status_code == 200
    assert (await client.get("/api/v1/admin/users-export?format=csv", headers=fh)).status_code == 403
    assert (await client.get("/api/v1/admin/audit-logs?format=xlsx", headers=sh)).status_code == 403
    assert (await client.get("/api/v1/admin/finance/reports/payments?format=csv", headers=sh)).status_code == 403


@pytest.mark.asyncio
async def test_csv_injection_is_neutralised(client):
    from app.services.reports import to_csv
    out = to_csv(["a"], [["=HYPERLINK(\"http://x\")"], ["-5"], ["@cmd"]]).decode("utf-8-sig")
    assert "'=HYPERLINK" in out and "\n-5" in out.replace("\r", "") and "'@cmd" in out


@pytest.mark.asyncio
async def test_price_preview_matches_saved_product(client):
    await set_rate("USD", "100000")
    _, h = await make_user(roles=("product_operator",))
    body = {"cost_price": "10", "cost_currency": "USD", "profit_percent": "20", "extra_fee": "5000",
            "variants": [{"title": "۳ ماهه", "cost_price": "25"}, {"title": "ثابت", "fixed_price": "777000"}]}
    r = await client.post("/api/v1/admin/products/price-preview", json=body, headers=h)
    assert r.status_code == 200, r.text
    p = r.json()["data"]
    # 10 * 100000 * 1.2 + 5000 = 1,205,000 (rounded up to step 1000)
    assert p["price"] == "1205000" and p["error"] is None
    assert p["variants"][0]["price"] == "3005000"
    assert p["variants"][1]["price"] == "777000"
    # saving the same inputs gives the same storefront price (single source of truth)
    full = {"title": "پیش‌نمایش", **{k: v for k, v in body.items() if k != "variants"}, "variants": body["variants"]}
    saved = (await client.post("/api/v1/admin/products", json=full, headers=h)).json()["data"]
    assert saved["price"] == p["price"]
    pub = (await client.get(f"/api/v1/products/{saved['slug']}")).json()["data"]
    assert pub["price"] == p["price"]
    # nothing persisted by the preview itself
    async with SessionLocal() as db:
        n = (await db.execute(text("SELECT count(*) FROM products WHERE title='پیش‌نمایش'"))).scalar_one()
    assert n == 1


@pytest.mark.asyncio
async def test_price_preview_reports_missing_rate(client):
    _, h = await make_user(roles=("product_operator",))
    r = await client.post("/api/v1/admin/products/price-preview", json={"cost_price": "3", "cost_currency": "ZZZ"}, headers=h)
    d = r.json()["data"]
    assert d["price"] is None and "ZZZ" in d["error"]


@pytest.mark.asyncio
async def test_product_update_soft_deletes_variants_and_toggle(client):
    _, h = await make_user(roles=("product_operator",))
    p = await make_product()
    base = {"title": "آپدیت", "fixed_price": "200000", "variants": [{"title": "A", "fixed_price": "1000"}, {"title": "B", "fixed_price": "2000"}]}
    d = (await client.put(f"/api/v1/admin/products/{p.id}", json=base, headers=h)).json()["data"]
    a, b = d["variants"]
    # drop B from the payload -> it is deactivated, never deleted (past orders reference it)
    d = (await client.put(f"/api/v1/admin/products/{p.id}", json={**base, "variants": [{"id": a["id"], "title": "A2", "fixed_price": "1500"}]}, headers=h)).json()["data"]
    v = {x["id"]: x for x in d["variants"]}
    assert v[a["id"]]["title"] == "A2" and v[a["id"]]["is_active"] is True
    assert v[b["id"]]["is_active"] is False
    assert (await client.patch(f"/api/v1/admin/products/{p.id}", json={"is_featured": True}, headers=h)).status_code == 200
    d = (await client.get(f"/api/v1/admin/products/{p.id}", headers=h)).json()["data"]
    assert d["is_featured"] is True and d["title"] == "آپدیت"
    assert (await client.delete(f"/api/v1/admin/products/{p.id}", headers=h)).status_code == 200
    d = (await client.get(f"/api/v1/admin/products/{p.id}", headers=h)).json()["data"]
    assert d["deleted"] is True  # soft delete keeps the row
    assert (await client.get(f"/api/v1/products/{p.slug}")).status_code == 404


@pytest.mark.asyncio
async def test_mfa_reset_owner_only(client):
    owner, oh = await make_user(roles=("owner",))
    admin, ah = await make_user(roles=("admin",))
    staff, sh = await make_user(roles=("support",))
    assert (await client.post(f"/api/v1/admin/users/{staff.id}/mfa-reset", json={"reason": "گوشی گم شد"}, headers=ah)).status_code == 403
    assert (await client.post(f"/api/v1/admin/users/{owner.id}/mfa-reset", json={"reason": "خودم"}, headers=oh)).status_code == 409
    assert (await client.post(f"/api/v1/admin/users/{staff.id}/mfa-reset", json={"reason": "گوشی گم شد"}, headers=oh)).status_code == 200
    # the support user's sessions were revoked and TOTP must be enrolled again
    assert (await client.get("/api/v1/admin/me", headers=sh)).status_code == 401
    async with SessionLocal() as db:
        row = (await db.execute(text("SELECT totp_enabled, totp_secret_enc FROM users WHERE id=:i"), {"i": staff.id})).one()
    assert row == (False, None)


@pytest.mark.asyncio
async def test_settings_put_validates_and_audits(client):
    owner, h = await make_user(roles=("owner",))
    bad = await client.put("/api/v1/admin/settings/pricing", json={"value": {"default_profit_percent": "-1"}}, headers=h)
    assert bad.status_code == 422
    assert (await client.put("/api/v1/admin/settings/nope", json={"value": {}}, headers=h)).status_code == 422
    cur = (await client.get("/api/v1/admin/settings", headers=h)).json()["data"]["pricing"]
    ok = await client.put("/api/v1/admin/settings/pricing", json={"value": {**cur, "global_fee_toman": "0"}}, headers=h)
    assert ok.status_code == 200
    logs = (await client.get("/api/v1/admin/audit-logs?entity_type=setting&entity_id=pricing", headers=h)).json()["data"]
    assert logs and logs[0]["before"] is not None


@pytest.mark.asyncio
async def test_specs_use_label_and_accept_legacy_key(client):
    _, h = await make_user(roles=("product_operator",))
    body = {"title": "مشخصات", "fixed_price": "100000",
            "specs": [{"label": "منطقه", "value": "جهانی"}, {"key": "نوع", "value": "کد"}]}
    d = (await client.post("/api/v1/admin/products", json=body, headers=h)).json()["data"]
    assert d["specs"] == [{"label": "منطقه", "value": "جهانی"}, {"label": "نوع", "value": "کد"}]
    pub = (await client.get(f"/api/v1/products/{d['slug']}")).json()["data"]
    assert pub["specs"][1]["label"] == "نوع"


@pytest.mark.asyncio
async def test_required_field_type_is_validated_server_side(client):
    _, ah = await make_user(roles=("product_operator",))
    body = {"title": "اکانت", "fixed_price": "100000",
            "required_fields": [{"key": "email", "label": "ایمیل حساب", "type": "email", "required": True}]}
    p = (await client.post("/api/v1/admin/products", json=body, headers=ah)).json()["data"]
    assert p["required_fields"][0]["type"] == "email"
    _, uh = await make_user()
    bad = await client.post("/api/v1/cart/items", json={"product_id": p["id"], "quantity": 1, "customer_input": {"email": "not-an-email"}}, headers=uh)
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "input_invalid"
    good = await client.post("/api/v1/cart/items", json={"product_id": p["id"], "quantity": 1, "customer_input": {"email": "me@example.com"}}, headers=uh)
    assert good.status_code == 200, good.text


@pytest.mark.asyncio
async def test_product_audit_snapshot_is_typed_and_filter_is_literal_prefix(client):
    _, h = await make_user(roles=("owner",), mfa=True)
    p = (await client.post("/api/v1/admin/products", json={"title": "ممیزی", "fixed_price": "50000"}, headers=h)).json()["data"]
    r = await client.put(f"/api/v1/admin/products/{p['id']}", json={"title": "ممیزی", "fixed_price": "50000", "is_visible": False, "profit_percent": "12.5"}, headers=h)
    assert r.status_code == 200, r.text
    logs = (await client.get("/api/v1/admin/audit-logs", params={"action": "product.update", "entity_id": str(p["id"])}, headers=h)).json()["data"]
    assert logs and logs[0]["before"]["is_visible"] is True and logs[0]["after"]["is_visible"] is False
    assert logs[0]["after"]["profit_percent"] == "12.5"
    # "%" / "_" are literal, not wildcards
    assert (await client.get("/api/v1/admin/audit-logs", params={"action": "%"}, headers=h)).json()["data"] == []
    assert (await client.get("/api/v1/admin/audit-logs", params={"action": "product_update"}, headers=h)).json()["data"] == []


@pytest.mark.asyncio
@pytest.mark.parametrize("key,value,field", [
    ("wallet", {"min_topup_toman": "60000000", "max_topup_toman": "50000000"}, ""),
    ("pricing", {"default_profit_percent": "-1"}, "default_profit_percent"),
    ("pricing", {"rounding_step_toman": "0"}, "rounding_step_toman"),
    ("orders", {"max_fulfillment_attempts": 0}, "max_fulfillment_attempts"),
    ("affiliate", {"default_commission_percent": "80"}, "default_commission_percent"),
    ("pricing", {"unknown_field": "1"}, "unknown_field"),
    ("store", {"banners": [{"title": "x", "link": "javascript:alert(1)"}]}, "banners.0.link"),
    ("store", {"banners": [{"title": "x", "image_url": "//evil.example/a.png"}]}, "banners.0.image_url"),
])
async def test_settings_validation_rejects_bad_values(client, key, value, field):
    _, h = await make_user(roles=("owner",), mfa=True)
    r = await client.put(f"/api/v1/admin/settings/{key}", json={"value": value}, headers=h)
    assert r.status_code == 422, r.text
    if field:
        assert any(d["field"] == field for d in r.json()["error"]["details"]), r.json()


@pytest.mark.asyncio
async def test_settings_partial_update_is_merged_and_normalized(client):
    _, h = await make_user(roles=("owner",), mfa=True)
    r = await client.put("/api/v1/admin/settings/pricing", json={"value": {"default_profit_percent": "12.50"}}, headers=h)
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["default_profit_percent"] == "12.5" and d["rounding_step_toman"] == "1000"
    ok_banner = {"banners": [{"title": "یلدا", "link": "/category/gift-cards", "image_url": "https://cdn.example.com/b.webp"}]}
    assert (await client.put("/api/v1/admin/settings/store", json={"value": ok_banner}, headers=h)).status_code == 200


@pytest.mark.asyncio
async def test_dashboard_hides_money_from_non_finance_staff(client):
    _, sh = await make_user(roles=("support",), mfa=True)
    d = (await client.get("/api/v1/admin/dashboard", headers=sh)).json()["data"]
    assert d["finance_visible"] is False
    for k in ("sales_today", "sales_month", "revenue_total", "profit_estimate", "wallet_liability", "payments_success"):
        assert k not in d
    assert all(set(r) == {"date", "orders"} for r in d["charts"]["daily"])
    assert d["charts"]["payment_methods"] == [] and d["charts"]["monthly"] == []
    assert all(p["balance"] is None for p in d["providers"])
    assert "orders_pending" in d and "tickets_open" in d
    _, fh = await make_user(roles=("finance_manager",), mfa=True)
    f = (await client.get("/api/v1/admin/dashboard", headers=fh)).json()["data"]
    assert f["finance_visible"] is True and "profit_estimate" in f


@pytest.mark.asyncio
async def test_console_badges_follow_permissions(client):
    # Owner sees every counter; support only what it can act on; customers are refused.
    _, oh = await make_user(roles=("owner",), mfa=True)
    o = (await client.get("/api/v1/admin/badges", headers=oh)).json()["data"]
    assert set(o) == {"orders_active", "orders_failed", "refunds_pending", "tickets_waiting", "payouts_requested", "reviews_pending", "questions_pending"}
    assert all(isinstance(v, int) and v >= 0 for v in o.values())
    _, sh = await make_user(roles=("support",), mfa=True)
    s = (await client.get("/api/v1/admin/badges", headers=sh)).json()["data"]
    assert set(s) == {"orders_active", "orders_failed", "refunds_pending", "tickets_waiting", "reviews_pending", "questions_pending"}
    _, ch = await make_user()
    assert (await client.get("/api/v1/admin/badges", headers=ch)).status_code == 403
    _, nh = await make_user(roles=("owner",), mfa=False)
    assert (await client.get("/api/v1/admin/badges", headers=nh)).status_code in (401, 403)
