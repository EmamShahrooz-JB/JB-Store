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
    "verification": lambda: email_templates.verification(
        "482915", link="/verify-email#token=" + "P" * 43, expires_minutes=30,
        email="buyer@example.com"),
    "verification-no-code": lambda: email_templates.verification(
        None, link="/verify-email#token=" + "P" * 43, expires_minutes=30),
    "notification-order": lambda: email_templates.notice(
        "سفارش شما ارسال شد", "کد رهگیری پستی: ۲۴۵۰۷۸۹۰۱۱۲۳\nمبلغ: ۱٫۲۵۰٫۰۰۰ تومان",
        link="/account/orders/1284", event="order_status"),
    "notification-no-link": lambda: email_templates.notice(
        "به جی‌بی استور خوش آمدید",
        "ایمیل شما تأیید شد. از حساب خود می‌توانید سفارش‌ها، پرداخت‌ها و تنظیمات امنیتی را مدیریت کنید."),
    "operator-test": lambda: email_templates.notice(
        "آزمایش ارسال ایمیل جی‌بی استور",
        "این پیام آزمایشی به درخواست مدیر سایت ارسال شده است و نیازی به اقدام ندارد. "
        "اگر آن را دریافت کرده‌اید، مسیر ارسال ایمیل فروشگاه درست کار می‌کند."),
}


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, build in CASES.items():
        text, html = build()
        (OUT / f"{name}.html").write_text(html, encoding="utf-8")
        (OUT / f"{name}.txt").write_text(text, encoding="utf-8")
        print(f"{name:<20} html={len(html):>6} bytes   text={len(text):>4} bytes")
    print(f"\nwritten to {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
