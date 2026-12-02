"""DEVELOPMENT-ONLY sample catalog for local UI work. Refuses to run outside development/test.

Usage:  APP_ENV=development python -m scripts.dev_seed
"""
import asyncio
import sys
from decimal import Decimal

from sqlalchemy import select

from app.core.config import settings
from app.core.database import SessionLocal
from app.models import Category, ExchangeRate, Product, ProductVariant

if settings.APP_ENV not in ("development", "test"):
    sys.exit("dev_seed is only allowed with APP_ENV=development (never on production data).")

CATS = [("گیفت کارت", "gift-cards", "🎁", "گیفت‌کارت‌های اپ‌استور، گوگل‌پلی، استیم و پلی‌استیشن"),
        ("اشتراک نرم‌افزار", "subscriptions", "⭐", "اشتراک سرویس‌های محبوب جهانی"),
        ("بازی", "games", "🎮", "خرید بازی و آیتم‌های درون‌بازی"),
        ("خدمات ارزی", "fx-services", "💳", "پرداخت هزینه سایت‌ها و خدمات خارجی"),
        ("هوش مصنوعی", "ai-tools", "🤖", "اشتراک ابزارهای هوش مصنوعی")]

PRODUCTS = [
    ("gift-cards", "گیفت کارت اپل ۱۰ دلاری (آمریکا)", "apple-10", dict(cost_price=Decimal("10.4"), cost_currency="USD", profit_percent=Decimal("8")), True, None),
    ("gift-cards", "گیفت کارت گوگل پلی ۲۵ دلاری", "google-play-25", dict(cost_price=Decimal("25.5"), cost_currency="USD", discount_percent=Decimal("5")), True, None),
    ("gift-cards", "گیفت کارت استیم ۲۰ دلاری", "steam-20", dict(cost_price=Decimal("20.8"), cost_currency="USD"), False, 3),
    ("subscriptions", "اشتراک یک‌ماهه اسپاتیفای پریمیوم", "spotify-1m", dict(fixed_price=Decimal("289000"), compare_at_price=Decimal("340000")), True, None),
    ("subscriptions", "اشتراک یوتیوب پریمیوم", "youtube-premium", dict(fixed_price=Decimal("249000")), False, None),
    ("games", "۱۰۰۰ وی‌باکس فورتنایت", "fortnite-1000", dict(cost_price=Decimal("8.99"), cost_currency="USD"), False, None),
    ("fx-services", "پرداخت هزینه ثبت‌نام آزمون (تا ۱۰۰ دلار)", "exam-fee", dict(cost_price=Decimal("100"), cost_currency="USD", extra_fee=Decimal("150000")), False, None),
    ("ai-tools", "اشتراک ماهانه ChatGPT Plus", "chatgpt-plus", dict(cost_price=Decimal("20"), cost_currency="USD", profit_percent=Decimal("12")), True, None),
]


async def main():
    async with SessionLocal() as db:
        if (await db.execute(select(Category).where(Category.slug == "gift-cards"))).scalar_one_or_none():
            print("already seeded")
            return
        db.add(ExchangeRate(currency="USD", rate_toman=Decimal("98500"), source="manual"))
        cats = {}
        for i, (name, slug, icon, desc) in enumerate(CATS):
            c = Category(name=name, slug=slug, icon=icon, description=desc, sort_order=i)
            db.add(c)
            await db.flush()
            cats[slug] = c.id
        for cat, title, slug, price, featured, stock in PRODUCTS:
            p = Product(title=title, slug=slug, category_id=cats[cat], status="active", is_visible=True, is_featured=featured,
                        fulfillment_type="manual", stock=stock, delivery_time="کمتر از ۳۰ دقیقه",
                        short_description="تحویل آنی پس از پرداخت؛ کد در حساب کاربری و ربات نمایش داده می‌شود.",
                        description="این محصول پس از تأیید پرداخت توسط کارشناس آماده و تحویل داده می‌شود.\nدر صورت عدم امکان تحویل، مبلغ به کیف پول شما بازگردانده می‌شود.",
                        specs=[{"label": "منطقه", "value": "جهانی"}, {"label": "نوع تحویل", "value": "کد دیجیتال"}],
                        allow_quantity=cat == "gift-cards", max_per_order=5 if cat == "gift-cards" else 1, **price)
            if slug == "chatgpt-plus":
                p.required_fields = [{"key": "email", "label": "ایمیل حساب", "type": "email", "required": True}]
            db.add(p)
            await db.flush()
            if slug == "youtube-premium":
                db.add_all([ProductVariant(product_id=p.id, title="یک ماهه", fixed_price=Decimal("249000"), is_active=True, sort_order=0),
                            ProductVariant(product_id=p.id, title="سه ماهه", fixed_price=Decimal("690000"), is_active=True, sort_order=1)])
        await db.commit()
        print("seeded", len(PRODUCTS), "products")

asyncio.run(main())
