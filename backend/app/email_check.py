"""Operator-only SMTP check. No HTTP send endpoint, CLI secret flags, or secret output.
Run from backend after migrations, with the same private environment as the worker:
  python -m app.email_check
  python -m app.email_check --send-test --to YOUR_AUTHORISED_ADDRESS --delivery-key UNIQUE_TEST_ID
A test send is deliberately opt-in and uses the production adapter/quota/receipt code.
"""
import argparse
import asyncio
import json

from app.services import email_delivery
from app.services.email_templates import notice


async def run(args) -> int:
    problems = email_delivery.config_problems()
    if problems:
        print(json.dumps({"ok": False, "code": "email_not_configured", "problems": problems}, ensure_ascii=False))
        return 2
    try:
        await email_delivery.check_connection()
        result = {"ok": True, "transport": email_delivery.mail_transport(),
                  "authenticated_tls": True, "smtp_accepted": False, "inbox_confirmed": False}
        if args.send_test:
            text, html = notice(
                "آزمایش ارسال ایمیل جی‌بی استور",
                "این پیام آزمایشی به درخواست مدیر سایت ارسال شده است و نیازی به اقدام ندارد. "
                "اگر آن را دریافت کرده‌اید، مسیر ارسال ایمیل فروشگاه درست کار می‌کند.")
            await email_delivery.send(args.to, "آزمایش ارسال ایمیل جی‌بی استور", text, html, delivery_key="operator-test:" + args.delivery_key)
            result["smtp_accepted"] = True
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except email_delivery.EmailDeliveryError as exc:
        print(json.dumps({"ok": False, "code": exc.code, "retryable": exc.retryable,
                          "uncertain": exc.uncertain, "retry_after": exc.retry_after if exc.retryable else None}))
        return 1
    except Exception:
        # Avoid tracebacks with SMTP/db parameters. Investigate infrastructure using redacted monitoring.
        print(json.dumps({"ok": False, "code": "email_check_internal"}))
        return 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--send-test', action='store_true')
    parser.add_argument('--to', help='Only an address whose owner authorised this one test')
    parser.add_argument('--delivery-key', help='Unique non-secret test ID; reuse to prevent accidental duplicate send')
    args = parser.parse_args()
    if args.send_test and (not args.to or not args.delivery_key or len(args.delivery_key) > 120):
        parser.error('--send-test requires --to and --delivery-key (at most 120 characters)')
    if not args.send_test and (args.to or args.delivery_key):
        parser.error('--to/--delivery-key require explicit --send-test')
    raise SystemExit(asyncio.run(run(args)))


if __name__ == '__main__':
    main()
