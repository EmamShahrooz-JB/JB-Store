"""Solar Hijri dates and Persian labels in financial reports / exports; account activity history."""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone

import pytest

from app.core.jalali import format_jalali, gregorian_to_jalali, jalali_to_gregorian
from tests.conftest import make_user


def test_known_jalali_dates():
    assert gregorian_to_jalali(2026, 12, 1) == (1405, 9, 10)
    assert gregorian_to_jalali(2025, 3, 21) == (1404, 1, 1)   # Nowruz 1404
    assert gregorian_to_jalali(2024, 3, 20) == (1403, 1, 1)   # Nowruz 1403
    assert gregorian_to_jalali(2025, 3, 20) == (1403, 12, 30)  # 1403 is a leap year
    assert jalali_to_gregorian(1405, 9, 10) == (2026, 12, 1)


def test_jalali_roundtrip_every_day():
    d = date(1995, 1, 1)
    while d < date(2040, 1, 1):
        assert jalali_to_gregorian(*gregorian_to_jalali(d.year, d.month, d.day)) == (d.year, d.month, d.day), d
        d += timedelta(days=1)


def test_format_jalali_uses_tehran_time():
    # 20:45 UTC on 1 Dec 2026 is already 00:15 on 2 Dec in Tehran (+03:30) -> 11 Azar 1405
    assert format_jalali(datetime(2026, 12, 1, 20, 45, tzinfo=timezone.utc)) == "1405/09/11 00:15"
    assert format_jalali(date(2026, 12, 1)) == "1405/09/10"


@pytest.mark.asyncio
async def test_finance_report_is_persian_and_jalali(client):
    await make_user(balance=150000)  # creates an "adjustment" wallet credit
    _, fh = await make_user(roles=("finance_manager",))
    r = await client.get("/api/v1/admin/finance/reports/topups?format=json", headers=fh)
    assert r.status_code == 200, r.text
    rep = r.json()["data"]
    assert rep["headers"] == ["شناسه", "تاریخ", "نوع", "مبلغ", "کاربر"]
    assert rep["rows"], "expected at least one top-up row"
    row = rep["rows"][0]
    assert re.fullmatch(r"14\d\d/\d\d/\d\d \d\d:\d\d", row[1]), row[1]
    types = {r[2] for r in rep["rows"]}
    assert "اصلاح دستی" in types and "adjustment" not in types
    csv_text = (await client.get("/api/v1/admin/finance/reports/topups?format=csv", headers=fh)).content.decode("utf-8-sig")
    assert "اصلاح دستی" in csv_text and re.search(r"14\d\d/\d\d/\d\d", csv_text)


@pytest.mark.asyncio
async def test_activity_history_records_session_revocation(client):
    from app.core.database import SessionLocal
    from app.services import auth as auth_service
    user, h = await make_user()
    async with SessionLocal() as db:
        await auth_service.create_session(db, user, ip="10.0.0.9", user_agent="Mozilla/5.0 (Windows NT 10.0) Chrome/130.0")
        await db.commit()
    sessions = (await client.get("/api/v1/auth/sessions", headers=h)).json()["data"]
    other = next(s for s in sessions if not s["current"])
    assert (await client.delete(f"/api/v1/auth/sessions/{other['id']}", headers=h)).status_code == 200
    acts = (await client.get("/api/v1/users/me/activities", headers=h)).json()["data"]
    assert acts[0]["action"] == "session_revoked"
