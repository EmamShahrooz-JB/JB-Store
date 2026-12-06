"""Network-free, escaped, table-layout Persian transactional email templates.

Design goals, in order:

1. Deliverability — no external images, fonts, tracking pixels or CSS files, so
   nothing is fetched and nothing looks like a marketing template. The text part
   always carries the same code and link as the HTML part.
2. Safety — every interpolated value goes through ``html.escape``; links are
   re-derived from ``SITE_URL`` and must be https, absolute-path, single-slash.
3. Client coverage — tables and inline styles only (Outlook via MSO conditionals,
   Gmail, Apple Mail, Thunderbird). Dark mode degrades through a media query.
4. Copy-paste fidelity — the OTP is printed in ASCII digits, never Persian
   digits, because a pasted ۴۸۲۹۱۵ fails an ASCII-only validator.
"""
from __future__ import annotations

from html import escape
from urllib.parse import urlsplit

from app.core.config import settings

# Brand tokens. Kept here so the mail and the storefront cannot drift apart.
INK = "#17122B"
MUTED = "#6B6478"
FAINT = "#9A93A8"
BRAND = "#6D3BEF"
BRAND_DEEP = "#4B1FD1"
SURFACE = "#FFFFFF"
PAGE = "#F4F3FB"
HAIRLINE = "#E7E3F4"
CODE_BG = "#F5F2FE"
CODE_BORDER = "#DFD6FB"
ACCENT = "#12B981"

FONT = "Vazirmatn, 'Segoe UI', Tahoma, Arial, sans-serif"
MONO = "'SF Mono', 'Cascadia Mono', Consolas, 'Courier New', monospace"


def safe_link(path: str | None) -> str | None:
    if not path or not path.startswith("/") or path.startswith("//") or any(c in path for c in ("\\", "\r", "\n")):
        return None
    base = settings.SITE_URL.rstrip("/")
    return base + path if urlsplit(base).scheme == "https" else None


_FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def fa_num(value: int | str) -> str:
    """Persian digits for prose. Never used for the OTP itself: a pasted ۴۸۲۹۱۵
    fails an ASCII-only validator, so the code always stays ASCII."""
    return str(value).translate(_FA_DIGITS)


def _code_cells(code: str) -> str:
    """One boxed cell per character, so the code reads as a physical token."""
    cells = []
    for ch in code:
        cells.append(
            '<td class="codecell" align="center" valign="middle" width="50" height="64" '
            f'style="width:50px;height:64px;background:{SURFACE};border:2px solid {CODE_BORDER};'
            f'border-radius:16px;font-family:{MONO};font-size:30px;font-weight:700;'
            f'color:{BRAND_DEEP};line-height:60px">{escape(ch)}</td>'
        )
    return (
        '<table role="presentation" cellspacing="0" cellpadding="0" border="0" dir="ltr" '
        'align="center" style="margin:0 auto"><tr>'
        + '<td width="8" style="width:8px">&nbsp;</td>'.join(cells)
        + "</tr></table>"
    )


def render(
    title: str,
    body: str,
    *,
    link: str | None = None,
    code: str | None = None,
    expires_minutes: int | None = None,
    preheader: str | None = None,
) -> tuple[str, str]:
    """Return ``(text, html)`` for one transactional message."""
    url = safe_link(link)

    # ---------------------------------------------------------------- text part
    text = title + "\n\n" + body
    if code:
        text += "\n\nکد یک‌بارمصرف: " + code
    if expires_minutes:
        text += f"\nاین کد تا {expires_minutes} دقیقه دیگر معتبر است."
    if url:
        text += "\n\n" + url
    text += (
        "\n\n— — —\nجی‌بی استور\n"
        "این پیام تراکنشی است و پاسخ به آن خوانده نمی‌شود. "
        "هیچ‌وقت کد تأیید یا رمز عبور خود را با کسی به اشتراک نگذارید.\n"
        "اگر این درخواست از شما نبود، همین ایمیل را نادیده بگیرید؛ حسابی بدون تأیید شما فعال نمی‌شود.\n"
    )

    # ---------------------------------------------------------------- html part
    snippet = preheader or (f"کد تأیید شما: {code}" if code else title)

    otp_block = ""
    if code:
        expiry = ""
        if expires_minutes:
            expiry = (
                f'<tr><td align="center" style="padding:14px 0 0;font-family:{FONT};'
                f'font-size:13px;color:{MUTED}" class="muted">این کد تا <b class="ink" style="color:{INK}">{fa_num(expires_minutes)} دقیقه</b> '
                "دیگر معتبر است و فقط یک بار قابل استفاده است.</td></tr>"
            )
        otp_block = (
            '<tr><td style="padding:6px 40px 0" align="center">'
            f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="softbox" '
            f'style="background:{SURFACE};background-image:linear-gradient(170deg,#FBFAFF 0%,#F4F0FF 100%);border:1px solid {CODE_BORDER};border-radius:22px">'
            '<tr><td align="center" style="padding:28px 16px 10px">'
            f'<div style="font-family:{FONT};font-size:12px;letter-spacing:.04em;color:{FAINT};'
            'text-transform:uppercase;padding-bottom:14px">کد یک‌بارمصرف</div>'
            + _code_cells(code)
            + "</td></tr>"
            + expiry
            + '<tr><td align="center" style="padding:14px 18px 22px;font-family:{f};font-size:12px;'
            f'color:{FAINT}">این کد را در صفحهٔ تأیید وارد کنید.</td></tr>'
            "</table></td></tr>"
        ).replace("{f}", FONT)

    button = ""
    if url:
        button = (
            '<tr><td align="center" style="padding:22px 40px 0">'
            '<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>'
            f'<td align="center" bgcolor="{BRAND}" style="border-radius:15px;box-shadow:0 10px 22px -8px rgba(109,59,239,.65);background-color:{BRAND};'
            f'background-image:linear-gradient(135deg,{BRAND} 0%,{BRAND_DEEP} 100%)">'
            "<!--[if mso]><v:roundrect xmlns:v=\"urn:schemas-microsoft-com:vml\" "
            f'href="{escape(url, quote=True)}" style="height:52px;v-text-anchor:middle;width:300px" '
            f'arcsize="27%" strokecolor="{BRAND}" fillcolor="{BRAND}">'
            "<w:anchorlock/><center style=\"color:#ffffff;font-family:Tahoma,sans-serif;"
            'font-size:16px;font-weight:bold">تأیید ایمیل</center></v:roundrect><![endif]-->'
            "<!--[if !mso]><!-->"
            f'<a href="{escape(url, quote=True)}" style="display:inline-block;padding:16px 46px;'
            f"font-family:{FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;"
            f'border-radius:14px;background-image:linear-gradient(135deg,{BRAND} 0%,{BRAND_DEEP} 100%)">'
            "تأیید ایمیل</a>"
            "<!--<![endif]-->"
            "</td></tr></table>"
            f'<div style="font-family:{FONT};font-size:12px;color:{FAINT};padding-top:12px">'
            "اگر دکمه کار نکرد، این نشانی را باز کنید:</div>"
            f'<div dir="ltr" style="font-family:{MONO};font-size:11px;color:{MUTED};'
            f'word-break:break-all;padding-top:4px;text-align:left">'
            f"{escape(url)}</div></td></tr>"
        )

    note = (
        f'<tr><td style="padding:26px 40px 0">'
        f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="softbox" '
        f'style="background:{CODE_BG};border-radius:14px">'
        f'<tr><td style="padding:16px 18px;font-family:{FONT};font-size:13px;line-height:2;color:{MUTED}">'
        f'<b class="ink" style="color:{INK}">هرگز این کد را با کسی به اشتراک نگذارید.</b><br>'
        "کارمندان جی‌بی استور هیچ‌وقت از شما کد تأیید نمی‌خواهند. "
        "اگر این درخواست از شما نبود، همین ایمیل را نادیده بگیرید."
        "</td></tr></table></td></tr>"
    )

    footer = (
        f'<tr><td style="padding:30px 40px 34px">'
        f'<div style="height:1px;background:{HAIRLINE};line-height:1px">&nbsp;</div>'
        f'<div style="font-family:{FONT};font-size:12px;line-height:2;color:{FAINT};padding-top:18px">'
        "جی‌بی استور — فروشگاه آنلاین<br>"
        "این پیام تراکنشی است و پاسخ به آن خوانده نمی‌شود."
        "</div></td></tr>"
    )

    html = f"""<!doctype html>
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
  a{{color:{BRAND}}}
  @media (max-width:600px){{
    .wrap{{width:100%!important}}
    .pad{{padding-left:22px!important;padding-right:22px!important}}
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
<div style="display:none;font-size:1px;color:{PAGE};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden">{escape(snippet)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="page" style="background:{PAGE}">
<tr><td align="center" style="padding:32px 12px">

<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="wrap card" style="width:600px;max-width:600px;background:{SURFACE};border:1px solid {HAIRLINE};border-radius:24px;overflow:hidden">

  <tr><td bgcolor="{BRAND}" style="background-color:{BRAND};background-image:linear-gradient(120deg,{BRAND_DEEP} 0%,{BRAND} 55%,#8B5CF6 100%);padding:24px 40px 22px" class="pad">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
      <td align="right" style="font-family:{FONT}">
        <span style="display:inline-block;width:34px;height:34px;line-height:34px;text-align:center;background:#ffffff;color:{BRAND_DEEP};font-weight:800;font-size:15px;border-radius:11px;vertical-align:middle">JB</span>
        <span style="display:inline-block;color:#ffffff;font-size:15px;font-weight:700;vertical-align:middle;padding-right:10px">فروشگاه جی‌بی</span>
      </td>
      <td align="left" style="font-family:{FONT}">
        <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.16);color:#FFFFFF;font-size:11px;letter-spacing:.02em">حساب کاربری</span>
      </td>
    </tr></table>
  </td></tr>

  <tr><td class="pad ink" style="padding:34px 40px 0;font-family:{FONT};direction:rtl;text-align:right">
    <h1 style="margin:0;font-size:22px;line-height:1.7;font-weight:800;color:{INK}">{escape(title)}</h1>
    <p style="margin:12px 0 0;font-size:14px;line-height:2;color:{MUTED}" class="muted">{escape(body).replace(chr(10), '<br>')}</p>
  </td></tr>


  {otp_block}
  {button}
  {note}
  {footer}

</table>

<div style="font-family:{FONT};font-size:11px;color:{FAINT};padding-top:18px" class="faint">
  برای امنیت حساب، این ایمیل را در پوشهٔ هرزنامه هم بررسی کنید.
</div>

</td></tr>
</table>
</body>
</html>"""
    return text, html
