#!/usr/bin/env python3
"""Render the transactional email templates to standalone .html files.

The output needs no network and no running app: it sets a placeholder SITE_URL,
imports the real template module and writes what Gmail would receive.

    cd backend && python -m scripts.render_email_preview
"""
from __future__ import annotations

import os
import pathlib
import sys

os.environ.setdefault("UPLOAD_DIR", "/tmp/jbpreview")
os.environ.setdefault("SITE_URL", "https://jb-store.go.altare.global")
os.environ.setdefault("APP_ENV", "development")

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from app.services import email_templates  # noqa: E402

OUT = pathlib.Path(__file__).resolve().parents[3] / "email-previews"

CASES = {
    "verify-code": dict(
        title="ایمیل خود را تأیید کنید",
        body="سلام 👋\nبرای فعال‌سازی حسابتان در جی‌بی استور، کد زیر را در صفحهٔ تأیید وارد کنید.",
        link="/account/verify-email#token=PREVIEW",
        code="482915",
        expires_minutes=30,
        preheader="کد تأیید شما ۴۸۲۹۱۵ است — تا ۳۰ دقیقه معتبر است.",
    ),
    "verify-code-no-link": dict(
        title="کد ورود شما",
        body="کد یک‌بارمصرف ورود به حساب:",
        code="731064",
        expires_minutes=10,
    ),
}


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, kwargs in CASES.items():
        text, html = email_templates.render(**kwargs)
        (OUT / f"{name}.html").write_text(html, encoding="utf-8")
        (OUT / f"{name}.txt").write_text(text, encoding="utf-8")
        print(f"{name:<20} html={len(html):>6} bytes   text={len(text):>4} bytes")
    print(f"\nwritten to {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
