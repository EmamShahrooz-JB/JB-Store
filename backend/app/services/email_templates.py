"""Network-free, escaped, table-layout Persian transactional email templates."""
from html import escape
from urllib.parse import urlsplit
from app.core.config import settings


def safe_link(path: str | None) -> str | None:
    if not path or not path.startswith('/') or path.startswith('//') or any(c in path for c in ('\\', '\r', '\n')):
        return None
    base = settings.SITE_URL.rstrip('/')
    return base + path if urlsplit(base).scheme == 'https' else None


def render(title: str, body: str, *, link: str | None = None, code: str | None = None) -> tuple[str, str]:
    url = safe_link(link)
    text = title + '\n\n' + body
    if code:
        text += '\nکد یک‌بارمصرف: ' + code
    if url:
        text += '\n' + url
    text += '\n\nجی‌بی استور | این پیام تراکنشی است. اطلاعات ورود خود را با دیگران به اشتراک نگذارید.'
    action = ('<p><a href="' + escape(url, quote=True) + '" style="display:inline-block;padding:14px 26px;background:#7955c8;color:#fff;text-decoration:none;border-radius:12px">مشاهده در جی‌بی استور</a></p>') if url else ''
    otp = ('<p dir="ltr" style="font-size:30px;letter-spacing:8px;font-weight:bold;color:#7955c8">' + escape(code) + '</p>') if code else ''
    html = ('<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>'
            '<body style="margin:0;background:#f7f5fc;color:#231c38;font-family:Tahoma,Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px">'
            '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e8e1f3;border-radius:20px"><tr><td dir="rtl" style="padding:28px;text-align:right;line-height:2">'
            '<p dir="ltr" style="color:#7955c8;font-weight:bold;text-align:right">JB STORE</p><h1 style="font-size:23px">' + escape(title) + '</h1><p>' + escape(body).replace('\n', '<br>') + '</p>' + otp + action +
            '<hr style="border:0;border-top:1px solid #eee"><p style="color:#655e72;font-size:12px">این پیام مربوط به حساب یا تراکنش شماست؛ اطلاعات ورود و کد تأیید را در اختیار دیگران قرار ندهید.</p></td></tr></table></td></tr></table></body></html>')
    return text, html
