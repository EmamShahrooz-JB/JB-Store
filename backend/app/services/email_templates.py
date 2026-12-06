"""Purpose-built transactional emails: one clear action, no navigation.

Design rules, in order:

1. **One job per message.** The verification email exists to get the address
   verified, so it carries exactly one button ("تأیید ایمیل من"). Notification
   emails carry none: a deep link is rendered as a quiet text link, because a
   button that competes with the message trains people to click without reading.
2. **No navigation.** No menus, no dashboard links, no "بازگشت به سایت". The only
   chrome is the brand lockup, which identifies the sender and is not clickable.
3. **Deliverability.** No external images, fonts, tracking pixels or CSS files, so
   nothing is fetched and nothing looks like a marketing template. Wording avoids
   spam-filter bait such as "این ایمیل را در پوشهٔ هرزنامه هم بررسی کنید".
4. **Safety.** Every interpolated value goes through ``html.escape``; links are
   re-derived from ``SITE_URL`` and must be https, absolute-path, single-slash.
5. **Client coverage.** Tables and inline styles only (Outlook via MSO conditionals,
   Gmail, Apple Mail, Thunderbird). Dark mode degrades through a media query.
6. **Copy-paste fidelity.** The OTP stays ASCII digits: a pasted ۴۸۲۹۱۵ fails an
   ASCII-only validator.
"""
from __future__ import annotations

import logging
from html import escape
from urllib.parse import urlsplit

from app.core.config import settings

log = logging.getLogger(__name__)

# Brand tokens, aligned with the storefront "Clay Aurora" palette so the mail and
# the site cannot drift apart.
INK = "#1C1642"
MUTED = "#6B6796"
FAINT = "#918EB5"
BRAND = "#6542F5"
BRAND_DEEP = "#5130D4"
SURFACE = "#FFFFFF"
PAGE = "#F3F0FF"
HAIRLINE = "#E0DDF0"
CODE_BG = "#F1EDFF"
CODE_BORDER = "#D4CAFF"
MINT = "#0A7D60"

FONT = "Vazirmatn, 'Segoe UI', Tahoma, Arial, sans-serif"
MONO = "'SF Mono', 'Cascadia Mono', Consolas, 'Courier New', monospace"

# Quiet text links for notifications. No buttons: these are references, not calls
# to action, and a wrong label is worse than no button at all.
LINK_LABELS = {
    "order_status": "مشاهدهٔ سفارش",
    "order_delivered": "مشاهدهٔ سفارش",
    "order_failed": "مشاهدهٔ سفارش",
    "order_processing": "مشاهدهٔ سفارش",
    "payment_success": "مشاهدهٔ سفارش",
    "payment_failed": "مشاهدهٔ سفارش",
    "purchase_invoice": "مشاهدهٔ فاکتور",
    "refund": "مشاهدهٔ بازپرداخت",
    "refund_request": "مشاهدهٔ درخواست بازپرداخت",
    "wallet_topup": "مشاهدهٔ کیف پول",
    "ticket_reply": "مشاهدهٔ گفتگو",
    "review_approved": "مشاهدهٔ نظر",
    "review_replied": "مشاهدهٔ پاسخ",
    "question_answered": "مشاهدهٔ پاسخ",
    "back_in_stock": "مشاهدهٔ محصول",
    "new_login": "بررسی نشست‌های فعال",
    "security": "تنظیمات امنیتی حساب",
    "welcome": "مشاهدهٔ حساب کاربری",
}


def link_label(event: str | None) -> str:
    return LINK_LABELS.get(event or "", "ادامه در جی‌بی استور")


def safe_link(path: str | None) -> str | None:
    """Absolute, same-site, single-slash URL or ``None``.

    Only absolute paths are accepted, so a caller can never inject an outside
    destination. Production demands https; development and staging accept http
    because ``SITE_URL`` there is ``http://localhost`` — refusing it would silently
    mail a link-less message, which is worse than a plain-http local link.
    """
    if not path or not path.startswith("/") or path.startswith("//") or any(c in path for c in ("\\", "\r", "\n")):
        return None
    base = settings.SITE_URL.rstrip("/")
    allowed = ("https",) if settings.APP_ENV == "production" else ("https", "http")
    return base + path if urlsplit(base).scheme in allowed else None


_FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def fa_num(value: int | str) -> str:
    """Persian digits for prose. Never used for the OTP itself."""
    return str(value).translate(_FA_DIGITS)


def _code_cells(code: str) -> str:
    """One boxed cell per character, so the code reads as a physical token."""
    cells = [
        '<td class="codecell" align="center" valign="middle" width="52" height="66" '
        f'style="width:52px;height:66px;background:{SURFACE};border:2px solid {CODE_BORDER};'
        f'border-radius:16px;font-family:{MONO};font-size:30px;font-weight:700;'
        f'color:{BRAND_DEEP};line-height:62px">{escape(ch)}</td>'
        for ch in code
    ]
    return (
        '<table role="presentation" cellspacing="0" cellpadding="0" border="0" dir="ltr" '
        'align="center" style="margin:0 auto"><tr>'
        + '<td width="7" style="width:7px">&nbsp;</td>'.join(cells)
        + "</tr></table>"
    )


def _button(url: str, label: str) -> str:
    """The single CTA. Bulletproof-ish: VML for Outlook, gradient anchor elsewhere."""
    href = escape(url, quote=True)
    text = escape(label)
    return (
        '<tr><td align="center" style="padding:26px 40px 0" class="pad">'
        '<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>'
        f'<td align="center" bgcolor="{BRAND}" style="border-radius:16px;'
        f"box-shadow:0 14px 26px -12px rgba(101,66,245,.75);background-color:{BRAND};"
        f'background-image:linear-gradient(135deg,{BRAND} 0%,{BRAND_DEEP} 100%)">'
        '<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" '
        f'href="{href}" style="height:54px;v-text-anchor:middle;width:280px" '
        f'arcsize="30%" strokecolor="{BRAND}" fillcolor="{BRAND}">'
        '<w:anchorlock/><center style="color:#ffffff;font-family:Tahoma,sans-serif;'
        f'font-size:16px;font-weight:bold">{text}</center></v:roundrect><![endif]-->'
        "<!--[if !mso]><!-->"
        f'<a href="{href}" style="display:inline-block;padding:17px 44px;'
        f"font-family:{FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;"
        f'border-radius:15px;background-image:linear-gradient(135deg,{BRAND} 0%,{BRAND_DEEP} 100%)">'
        f"{text}</a>"
        "<!--<![endif]-->"
        "</td></tr></table></td></tr>"
    )


def _fallback(url: str) -> str:
    """Plain-text copy of the link, for clients that strip styles or block buttons."""
    return (
        f'<tr><td align="center" style="padding:16px 40px 0" class="pad">'
        f'<div style="font-family:{FONT};font-size:12px;color:{FAINT}">اگر دکمه باز نشد، این نشانی را در مرورگر بچسبانید:</div>'
        '<div dir="ltr" style="font-family:' + MONO + ';font-size:10.5px;color:' + MUTED + ';'
        'word-break:break-all;padding-top:6px;text-align:center">' + escape(url) + "</div></td></tr>"
    )


def _text_link(url: str, label: str) -> str:
    return (
        f'<tr><td style="padding:22px 40px 0" class="pad">'
        f'<div style="font-family:{FONT};font-size:13px;color:{MUTED}">'
        f'<a href="{escape(url, quote=True)}" style="color:{BRAND_DEEP};font-weight:700;text-decoration:underline">'
        f"{escape(label)}</a></div></td></tr>"
    )


def _note(text_html: str) -> str:
    return (
        '<tr><td style="padding:24px 40px 0" class="pad">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="softbox" '
        f'style="background:{CODE_BG};border-radius:14px">'
        f'<tr><td style="padding:14px 16px;font-family:{FONT};font-size:12.5px;line-height:2;color:{MUTED}">'
        f"{text_html}</td></tr></table></td></tr>"
    )


def _footer() -> str:
    help_url = safe_link("/help")
    help_line = (
        f'<div style="padding-top:10px">نیاز به کمک دارید؟ '
        f'<a href="{escape(help_url, quote=True)}" style="color:{MUTED};text-decoration:underline">مرکز راهنما</a></div>'
        if help_url else ""
    )
    return (
        '<tr><td style="padding:28px 40px 32px" class="pad">'
        f'<div class="hairline" style="height:1px;background:{HAIRLINE};line-height:1px">&nbsp;</div>'
        f'<div style="font-family:{FONT};font-size:11.5px;line-height:2;color:{FAINT};padding-top:16px">'
        "جی‌بی استور — فروشگاه آنلاین<br>"
        "این پیام تراکنشی است و پاسخ به آن خوانده نمی‌شود."
        f"{help_line}</div></td></tr>"
    )


def _html(*, preheader: str, heading: str, blocks: str, title: str) -> str:
    return f"""<!doctype html>
<html lang="fa" dir="rtl" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{escape(title)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
  html,body{{margin:0!important;padding:0!important;width:100%!important}}
  body{{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;background:{PAGE}}}
  table{{border-collapse:collapse!important;mso-table-lspace:0pt;mso-table-rspace:0pt}}
  img{{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}}
  a{{color:{BRAND_DEEP}}}
  @media (max-width:600px){{
    .wrap{{width:100%!important}}
    .pad{{padding-left:22px!important;padding-right:22px!important}}
    /* Six boxes plus gaps must still fit a 360px phone. */
    .codecell{{width:42px!important;height:56px!important;font-size:24px!important;line-height:52px!important;border-radius:13px!important}}
  }}
  @media (prefers-color-scheme:dark){{
    body,.page{{background:#0C0A16!important}}
    .card{{background:#15122A!important;border-color:#241F42!important}}
    .ink,.ink *{{color:#F3F1FB!important}}
    .muted{{color:#A8A1C0!important}}
    .faint{{color:#8B84A6!important}}
    .codecell{{background:#221D3E!important;border-color:#3B3268!important;color:#D6C9FF!important}}
    .softbox{{background:#1A1630!important;background-image:none!important;border-color:#2E2751!important}}
    .hairline{{background:#241F42!important}}
  }}
</style>
</head>
<body style="margin:0;padding:0;background:{PAGE}">
<div style="display:none;font-size:1px;color:{PAGE};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden">{escape(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="page" style="background:{PAGE}">
<tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="wrap card" style="width:600px;max-width:600px;background:{SURFACE};border:1px solid {HAIRLINE};border-radius:26px;overflow:hidden">

  <tr><td bgcolor="{BRAND}" style="background-color:{BRAND};background-image:linear-gradient(120deg,{BRAND_DEEP} 0%,{BRAND} 60%,#8B5CF6 100%);padding:22px 40px" class="pad">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
      <td align="right" style="font-family:{FONT}">
        <span style="display:inline-block;width:34px;height:34px;line-height:34px;text-align:center;background:#ffffff;color:{BRAND_DEEP};font-weight:800;font-size:15px;border-radius:11px;vertical-align:middle">JB</span>
        <span style="display:inline-block;color:#ffffff;font-size:15px;font-weight:700;vertical-align:middle;padding-right:10px">جی‌بی استور</span>
      </td>
    </tr></table>
  </td></tr>

  <tr><td class="pad ink" style="padding:32px 40px 0;font-family:{FONT};direction:rtl;text-align:right">
    <h1 style="margin:0;font-size:21px;line-height:1.7;font-weight:800;color:{INK}">{escape(heading)}</h1>
  </td></tr>

  {blocks}

  {_footer()}

</table>
</td></tr>
</table>
</body>
</html>"""


def verification(code: str | None, *, link: str | None = None, expires_minutes: int | None = None,
                 email: str | None = None) -> tuple[str, str]:
    """The verification message: one code, one button, one expiry, one warning."""
    url = safe_link(link) if link else None
    if link and not url:
        # Never promise a button that is not in the message: the code is still a
        # complete path to verification, so fall back to code-only wording.
        log.warning("email_templates: SITE_URL=%r is not usable for links; sending code-only mail", settings.SITE_URL)
    # "برای تأیید ایمیل خود" and "برای تأیید ایمیل x@y" are different sentences in
    # Persian, so build the phrase instead of gluing a fragment onto it. The address
    # is isolated LTR, otherwise the surrounding RTL run moves the @ and the dots.
    if email:
        dest_text = f"نشانی ایمیل {email}"
        dest_html = (f'نشانی ایمیل <span dir="ltr" style="font-family:{MONO};font-size:13px;'
                     f'color:{INK};unicode-bidi:isolate;direction:ltr;display:inline-block">{escape(email)}</span>')
    else:
        dest_text = dest_html = "نشانی ایمیل خود"

    # ------------------------------------------------------------------ text
    text = f"تأیید ایمیل جی‌بی استور\n\nبرای تأیید {dest_text} و فعال‌سازی حساب" + \
           ("، کد زیر را در صفحهٔ تأیید وارد کنید" + ("" if not url else " یا از دکمهٔ زیر استفاده کنید.")
            if code else "، از دکمهٔ زیر استفاده کنید.")
    if code:
        text += f"\n\nکد یک‌بارمصرف: {code}"
    if expires_minutes:
        text += (f"\nاین کد و لینک تا {fa_num(expires_minutes)} دقیقه دیگر معتبر و"
                 " فقط یک‌بار قابل استفاده هستند.")
    if url:
        text += "\n\n" + url
    text += (
        "\n\nهرگز این کد را با کسی به اشتراک نگذارید. کارمندان جی‌بی استور هیچ‌وقت از شما "
        "کد تأیید نمی‌خواهند.\n"
        "اگر این درخواست از شما نبود، این ایمیل را نادیده بگیرید؛ حسابی بدون تأیید شما فعال نمی‌شود.\n"
    )

    # ------------------------------------------------------------------ html
    blocks = ""
    if code:
        blocks += (
            '<tr><td style="padding:20px 40px 0" align="center" class="pad">'
            '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="softbox" '
            f'style="background:{SURFACE};background-image:linear-gradient(170deg,#FBFAFF 0%,#F1EDFF 100%);'
            f'border:1px solid {CODE_BORDER};border-radius:22px">'
            '<tr><td align="center" style="padding:24px 16px 8px">'
            f'<div style="font-family:{FONT};font-size:11.5px;letter-spacing:.06em;color:{FAINT};'
            'padding-bottom:14px">کد یک‌بارمصرف</div>'
            + _code_cells(code)
            + "</td></tr></table></td></tr>"
        )
    if url:
        blocks += _button(url, "تأیید ایمیل من")
        blocks += _fallback(url)

    meta = []
    if expires_minutes:
        meta.append(f"تا <b style=\"color:{INK}\">{fa_num(expires_minutes)} دقیقه</b> دیگر معتبر است")
    meta.append("فقط یک‌بار قابل استفاده است")
    blocks += (
        '<tr><td align="center" style="padding:18px 40px 0" class="pad">'
        f'<div class="muted" style="font-family:{FONT};font-size:12.5px;line-height:2;color:{MUTED}">'
        + " و ".join(meta) + "</div></td></tr>"
    )
    blocks += _note(
        f'<b class="ink" style="color:{INK}">هرگز این کد را با کسی به اشتراک نگذارید.</b><br>'
        "کارمندان جی‌بی استور هیچ‌وقت از شما کد تأیید نمی‌خواهند. اگر این درخواست از شما نبود، "
        "همین ایمیل را نادیده بگیرید؛ حسابی بدون تأیید شما فعال نمی‌شود."
    )

    heading = "تأیید ایمیل جی‌بی استور"
    preheader = f"کد تأیید شما {code} است — یک‌بارمصرف" if code else "لینک تأیید ایمیل شما"
    action = ("کد زیر را در صفحهٔ تأیید وارد کنید" + (" یا دکمهٔ زیر را بزنید." if url else ".")
              if code else "دکمهٔ زیر را بزنید.")
    intro = (
        f'<tr><td class="pad" style="padding:10px 40px 0;font-family:{FONT};direction:rtl;text-align:right">'
        f'<p class="muted" style="margin:0;font-size:14px;line-height:2;color:{MUTED}">'
        f"برای تأیید {dest_html} و فعال‌سازی حساب، {action}</p></td></tr>"
    )
    html = _html(preheader=preheader, heading=heading, blocks=intro + blocks, title=heading)
    return text, html


def notice(title: str, body: str, *, link: str | None = None, link_label_override: str | None = None,
           event: str | None = None, preheader: str | None = None) -> tuple[str, str]:
    """A notification: the message is the point, so it has no button.

    A deep link is offered as quiet text; the label names the destination, never
    "click here" and never a generic action the reader did not ask for.
    """
    url = safe_link(link) if link else None
    if link and not url:
        # Never promise a button that is not in the message: the code is still a
        # complete path to verification, so fall back to code-only wording.
        log.warning("email_templates: SITE_URL=%r is not usable for links; sending code-only mail", settings.SITE_URL)
    label = link_label_override or link_label(event)

    text = title + "\n\n" + body
    if url:
        text += f"\n\n{label}: {url}"
    text += "\n\n— — —\nجی‌بی استور — فروشگاه آنلاین\nاین پیام تراکنشی است و پاسخ به آن خوانده نمی‌شود.\n"

    paragraphs = "".join(
        f'<p class="muted" style="margin:{"14px" if i else "10px"} 0 0;font-size:14px;line-height:2;color:{MUTED}">{escape(part)}</p>'
        for i, part in enumerate(body.split("\n"))
        if part.strip()
    )
    blocks = (
        f'<tr><td class="pad" style="padding:0 40px;font-family:{FONT};direction:rtl;text-align:right">'
        f"{paragraphs}</td></tr>"
    )
    if url:
        blocks += _text_link(url, label)
    return text, _html(preheader=preheader or title, heading=title, blocks=blocks, title=title)


def render(title: str, body: str, *, link: str | None = None, code: str | None = None,
           expires_minutes: int | None = None, preheader: str | None = None) -> tuple[str, str]:
    """Backwards-compatible entry point.

    A code or an expiry means the caller is sending a verification, so it gets the
    one-button template; everything else is a notification and gets no button.
    """
    if code or expires_minutes:
        return verification(code, link=link, expires_minutes=expires_minutes)
    return notice(title, body, link=link, preheader=preheader)
