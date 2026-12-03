"""Runtime business settings (non-secret) stored in system_settings."""
from __future__ import annotations

import copy

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SystemSetting

DEFAULTS: dict = {
    "pricing": {"default_profit_percent": "15", "global_fee_toman": "0", "tax_percent": "0", "rounding_step_toman": "1000"},
    "loyalty": {"enabled": True, "points_per_10000_toman": 1, "point_value_toman": "100", "min_redeem_points": 50,
                "max_redeem_percent": "30", "tiers": [{"code": "normal", "name": "عادی", "min_points": 0, "multiplier": "1"},
                          {"code": "silver", "name": "نقره‌ای", "min_points": 500, "multiplier": "1.2"},
                          {"code": "gold", "name": "طلایی", "min_points": 2000, "multiplier": "1.5"},
                          {"code": "vip", "name": "VIP", "min_points": 6000, "multiplier": "2"}]},
    "orders": {"auto_refund_on_failure": True, "max_fulfillment_attempts": 6, "refund_request_days": 7},
    "affiliate": {"enabled": True, "default_commission_percent": "5", "min_payout_toman": "200000", "cookie_days": 30},
    "wallet": {"min_topup_toman": "10000", "max_topup_toman": "50000000"},
    "store": {"banners": [], "contact": {}, "pages": {}, "trust": {}},
    # Storefront availability: open | maintenance (temporary) | closed (store disabled). Staff always pass.
    "site": {"mode": "open", "message": "", "until": None},
    # Header quick links + footer columns (editable from the console: content -> menus)
    "navigation": {"header_links": [{"label": "پرفروش‌ها", "href": "/best-sellers"}, {"label": "حراج", "href": "/sale", "highlight": True}, {"label": "جشنواره‌ها", "href": "/campaigns"}, {"label": "مجله", "href": "/blog"}, {"label": "راهنما", "href": "/help"}], "footer_columns": [{"title": "فروشگاه", "links": [{"label": "دسته‌بندی‌ها", "href": "/categories"}, {"label": "برندها", "href": "/brands"}, {"label": "پرفروش‌ترین‌ها", "href": "/best-sellers"}, {"label": "تازه‌ها", "href": "/new"}, {"label": "حراج و تخفیف‌ها", "href": "/sale"}, {"label": "جشنواره‌ها", "href": "/campaigns"}, {"label": "کدهای تخفیف", "href": "/coupons"}, {"label": "مجلهٔ JB", "href": "/blog"}]}, {"title": "خدمات مشتریان", "links": [{"label": "مرکز راهنما", "href": "/help"}, {"label": "راهنمای خرید", "href": "/guide"}, {"label": "سؤالات متداول", "href": "/faq"}, {"label": "پیگیری سفارش", "href": "/track"}, {"label": "ارسال و تحویل", "href": "/delivery"}, {"label": "بازگشت و بازپرداخت", "href": "/returns"}, {"label": "پشتیبانی آنلاین", "href": "/support/chat"}]}, {"title": "قوانین", "links": [{"label": "قوانین و مقررات", "href": "/terms"}, {"label": "شرایط خرید و فروش", "href": "/terms-of-sale"}, {"label": "حریم خصوصی", "href": "/privacy"}, {"label": "سیاست کوکی‌ها", "href": "/cookies"}, {"label": "ضمانت و گارانتی", "href": "/warranty"}, {"label": "لغو سفارش", "href": "/cancellation"}, {"label": "رسیدگی به شکایات", "href": "/disputes"}]}, {"title": "جی‌بی استور", "links": [{"label": "درباره ما", "href": "/about"}, {"label": "چرا JB Store", "href": "/why-jb"}, {"label": "تماس با ما", "href": "/contact"}, {"label": "شکایات و پیشنهادات", "href": "/feedback"}, {"label": "مجوزها و نمادها", "href": "/trust"}, {"label": "همکاری در فروش", "href": "/account/affiliate"}, {"label": "نقشهٔ سایت", "href": "/sitemap"}]}], "footer_tagline": "خرید گیفت‌کارت، اشتراک و خدمات دیجیتال با قیمت شفاف تومانی، پرداخت امن و تحویل سریع؛ از وب‌سایت، تلگرام یا بله."},
}
EDITABLE_KEYS = set(DEFAULTS)


async def get_setting(db: AsyncSession, key: str) -> dict:
    row = await db.get(SystemSetting, key)
    base = copy.deepcopy(DEFAULTS.get(key, {}))
    if row and isinstance(row.value, dict):
        base.update(row.value)
    return base


async def set_setting(db: AsyncSession, key: str, value: dict, user_id: int | None) -> SystemSetting:
    row = await db.get(SystemSetting, key)
    if row is None:
        row = SystemSetting(key=key, value=value, updated_by=user_id)
        db.add(row)
    else:
        row.value = value
        row.updated_by = user_id
    await db.flush()
    return row


async def all_settings(db: AsyncSession) -> dict:
    rows = (await db.execute(select(SystemSetting))).scalars().all()
    out = {k: copy.deepcopy(v) for k, v in DEFAULTS.items()}
    for r in rows:
        if isinstance(r.value, dict):
            out.setdefault(r.key, {}).update(r.value)
    return out


# Default content pages (editable by the owner via settings "store.pages"). Plain text; "## " starts a heading,
# "؟" ending lines in the FAQ are questions.
DEFAULT_PAGES: dict[str, dict] = {
    "about": {"title": "درباره JB Store", "body": """JB Store فروشگاهی برای خرید سریع و مطمئن محصولات و خدمات دیجیتال است؛ از گیفت‌کارت و اشتراک نرم‌افزار تا خدماتی که نیاز به پرداخت ارزی دارند.

## چرا JB Store؟
قیمت‌ها به تومان و شفاف نمایش داده می‌شوند و مبلغ نهایی پیش از پرداخت مشخص است.
پرداخت از طریق درگاه رسمی بانکی یا کیف پول انجام می‌شود و همهٔ تراکنش‌ها قابل پیگیری هستند.
سفارش‌ها از وب‌سایت، ربات تلگرام و ربات بله با یک حساب کاربری یکسان ثبت و پیگیری می‌شوند.

## پشتیبانی
برای هر سؤال یا مشکل، از بخش تیکت‌ها در حساب کاربری خود با ما در ارتباط باشید."""},
    "terms": {"title": "قوانین و مقررات", "body": """## ثبت سفارش
با ثبت سفارش، کاربر تأیید می‌کند اطلاعات واردشده (از جمله اطلاعات مورد نیاز تحویل) صحیح است. مسئولیت ورود اطلاعات نادرست با کاربر است.

## قیمت و پرداخت
قیمت محصولاتی که بر پایهٔ ارز خارجی تأمین می‌شوند ممکن است با تغییر نرخ ارز تغییر کند. مبلغ نهایی هنگام ثبت سفارش ثابت می‌شود و پس از آن تغییر نمی‌کند.
سفارش پرداخت‌نشده پس از مدت مشخص‌شده به‌طور خودکار لغو می‌شود.

## تحویل
محصولات دیجیتال پس از تأیید پرداخت، به‌صورت خودکار یا توسط کارشناس تحویل داده می‌شوند. زمان تقریبی تحویل در صفحهٔ هر محصول درج شده است.

## بازگشت وجه
در صورت عدم امکان تحویل سفارش، مبلغ پرداختی به کیف پول کاربر بازگردانده می‌شود. محصولات دیجیتالی که کد یا اطلاعات آن‌ها تحویل شده است، به دلیل ماهیت دیجیتال قابل مرجوع نیستند، مگر در صورت معیوب بودن.

## حساب کاربری
هر کاربر مسئول حفظ امنیت حساب خود است. استفاده از فروشگاه برای فعالیت‌های غیرقانونی ممنوع است و منجر به مسدود شدن حساب می‌شود."""},
    "privacy": {"title": "حریم خصوصی", "body": """## اطلاعاتی که نگه می‌داریم
شمارهٔ موبایل، نام (اختیاری)، سوابق سفارش و پرداخت و پیام‌های پشتیبانی. اطلاعات کارت بانکی شما نزد ما ذخیره نمی‌شود و پرداخت در درگاه بانکی انجام می‌گیرد.

## نحوهٔ استفاده
این اطلاعات فقط برای پردازش سفارش، پشتیبانی، جلوگیری از تقلب و ارسال اعلان‌های مربوط به حساب شما استفاده می‌شود.

## امنیت
کدهای تحویل و اطلاعات حساس به‌صورت رمزنگاری‌شده نگهداری می‌شوند و دسترسی کارکنان به اطلاعات بر اساس نقش و با ثبت کامل رویدادها کنترل می‌شود."""},
    "faq": {"title": "سؤالات متداول", "body": """چطور ثبت‌نام کنم؟
کافی است شمارهٔ موبایل خود را وارد کنید و کد تأیید را بزنید؛ حساب شما به‌صورت خودکار ساخته می‌شود.

سفارشم کی تحویل می‌شود؟
بیشتر محصولات بلافاصله پس از پرداخت تحویل می‌شوند. زمان تحویل هر محصول در صفحهٔ آن نوشته شده و وضعیت سفارش در بخش سفارش‌ها قابل مشاهده است.

اگر سفارش انجام نشود چه می‌شود؟
مبلغ پرداختی به‌طور کامل به کیف پول شما برمی‌گردد و می‌توانید با آن خرید دیگری انجام دهید.

کیف پول چیست؟
کیف پول اعتبار شما در فروشگاه است. می‌توانید آن را از طریق درگاه یا گیفت‌کارت شارژ کنید و سریع‌تر خرید کنید.

آیا می‌توانم از ربات تلگرام یا بله خرید کنم؟
بله. با اتصال حساب در بخش «امنیت و اتصال‌ها»، سفارش‌ها، کیف پول و تیکت‌ها در همهٔ کانال‌ها یکسان خواهند بود.

باشگاه مشتریان چگونه کار می‌کند؟
با هر خرید امتیاز می‌گیرید و با افزایش امتیاز، سطح شما (عادی، نقره‌ای، طلایی، VIP) ارتقا پیدا می‌کند. امتیاز را می‌توانید هنگام پرداخت به‌عنوان تخفیف استفاده کنید."""},
}

from app.services.default_pages import EXTRA_PAGES  # noqa: E402

DEFAULT_PAGES.update(EXTRA_PAGES)
