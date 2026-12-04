# جی‌بی استور (JB-Store)

اکوسیستم فروشگاهی فارسی (راست‌به‌چپ) برای فروش محصولات و خدمات دیجیتال. واحد پول تومان است و منطقهٔ زمانی Asia/Tehran.
همهٔ بخش‌ها از یک بک‌اند و یک پایگاه‌دادهٔ مرکزی استفاده می‌کنند.

## ساختار مخزن

| مسیر | محتوا |
| --- | --- |
| `backend/` | API با FastAPI، SQLAlchemy و Alembic: سفارش، پرداخت زرین‌پال، کیف پول دفترکل، تأمین‌کننده IRMarket، ورود OTP با پیامک ملی پیامک، RBAC و MFA مدیران، اعلان‌ها و صف کارها |
| `backend/migrations/` | مهاجرت‌های پایگاه‌داده (PostgreSQL) |
| `backend/tests/` | تست‌های واحد، یکپارچه، API، پرداخت، کیف پول و همزمانی |
| `backend/scripts/` | ابزارهای مدیریتی (ساخت مالک، دادهٔ توسعه، بررسی‌های E2E) |
| `frontend/` | فروشگاه و پنل مدیریت با Next.js، TypeScript و Tailwind (پنل مدیریت روی مسیر مخفی `ADMIN_PATH`) |
| `bots/` | راهنمای ربات‌ها و ورودی‌های اجرا؛ پیاده‌سازی مشترک در `backend/app/bots`، فقط از API مرکزی |
| `infrastructure/` | Docker Compose، Nginx، اسکریپت‌ها و پایش (در حال توسعه) |
| `docs/` | مستندات فارسی |
| `assets/brand/` | فایل‌های اصلی لوگو |
| `tools/` | ابزارهای توسعه (ساخت نوت‌بوک Colab کد خام و انتقال طراحی UI) |
| `.env.example` | فهرست کامل متغیرهای محیطی با توضیح فارسی. **هیچ رمزی داخل مخزن نیست.** |

## اجرای محلی (توسعه)

پیش‌نیازها: Python 3.12 یا بالاتر، Node 20 یا بالاتر، PostgreSQL 16 یا بالاتر، Redis 7 یا بالاتر.

### راه‌اندازی بک‌اند

```bash
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements-dev.txt
cp .env.example backend/.env            # مقادیر را تکمیل کنید
cd backend && ../.venv/bin/alembic upgrade head
../.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
../.venv/bin/python -m app.workers.worker      # در ترمینال جداگانه
```

### راه‌اندازی فرانت‌اند

```bash
cd frontend && npm ci
# frontend/.env.local:  BACKEND_INTERNAL_URL=http://127.0.0.1:8000  و  ADMIN_PATH=<همان مقدار بک‌اند>
npm run build && npx next start -p 3000
```

### اجرای تست‌ها

```bash
cd backend && ../.venv/bin/pytest -q
```

## اصول

- منطق مالی فقط در بک‌اند پیاده‌سازی شده و همهٔ محاسبات با `Decimal` انجام می‌شود.
- اطلاعات کاربری و مالی هیچ‌وقت حذف فیزیکی نمی‌شوند و فقط حذف نرم (soft delete) دارند.
- هر سرویس خارجی که کلید یا اطلاعات اتصالش تنظیم نشده باشد، شبیه‌سازی نمی‌شود؛ غیرفعال می‌شود و وضعیتش در `/health` و پنل مدیریت نمایش داده می‌شود.
- اسرار فقط در متغیرهای محیطی نگهداری می‌شوند و در لاگ‌ها ثبت نمی‌شوند.

## مستندات

- [معماری](docs/ARCHITECTURE.md)
- [پیامک و ورود با ملی پیامک](docs/SMS_MELIPAYAMAK.md)

### ربات‌های تلگرام و بله

راهنمای قابلیت‌ها، مدیریت کامل، امنیت TOTP، اجرای همان برنامه و حدود آزمون زنده: [docs/BOTS.md](docs/BOTS.md).
