# دیپلوی JB-Store روی Altare.gg (اتصال مستقیم GitHub)

این مخزن طوری آماده شده که بعد از اتصال GitHub در کنسول Altare، هر push روی `main` خودکار بیلد و دیپلوی شود.
منبع همه‌ی تنظیمات: مستندات رسمی — https://docs.altare.gg/apps ، /apps/jobs ، /databases/postgres ، /databases/valkey ، /networking ، /cli/reference

## معماری

| جزء | نوع در Altare | پوشه (Root directory) | فرمان شروع |
|---|---|---|---|
| فرانت Next.js | App (GitHub) — `jbstore-web` | `frontend` | `frontend/Procfile` → `next start` روی `$PORT` |
| API فست‌اِی‌پی‌آی | App (GitHub) — `jbstore-api` | `backend` | `backend/Procfile` → `alembic upgrade head` و سپس `uvicorn` روی `$PORT` |
| ورکر صف | Process داخل `jbstore-api` | — | ورودی `worker` در `backend/Procfile` |
| پایگاه‌داده | Postgres مدیریت‌شده (PG17، TLS) | — | با «Connect» یا `altr postgres attach` |
| Redis | Valkey مدیریت‌شده (TLS) | — | با «Connect» یا `altr valkey attach` |

- مرورگر فقط با `jbstore-web` حرف می‌زند؛ Next مسیرهای `/api`، `/uploads` و `/health` را از شبکه‌ی خصوصی Altare
  (`http://jbstore-api.<team>.internal:<PORT>`) به API می‌فرستد. API لازم نیست آدرس عمومی داشته باشد.
- Altare از `Procfile` داخل Root directory فرمان `web` را برمی‌دارد و ورودی‌های دیگر (`worker`) را در صفحه‌ی
  **Processes** زیر «From your Procfile» آماده‌ی افزودن نشان می‌دهد.
- `DATABASE_URL` و `REDIS_URL` که Altare می‌دهد (`postgresql://…?sslmode=require` و `rediss://…`) مستقیماً قابل استفاده‌اند:
  `app/core/config.py` آن‌ها را به فرم asyncpg (`postgresql+asyncpg://…?ssl=require`) و TLS بدون بررسی زنجیره‌ی گواهی
  (`ssl_cert_reqs=none`، مطابق توصیه‌ی مستندات Valkey) تبدیل می‌کند. آدرس‌های قبلی بدون تغییر کار می‌کنند.

## راه‌اندازی یک‌باره

### ۱) کنسول (فقط از کنسول ممکن است)
در https://console.altare.gg/apps/new → **GitHub repository** → **Connect GitHub** و دسترسی به مخزن `JB-Store`، سپس دو اپ:

| | `jbstore-api` | `jbstore-web` |
|---|---|---|
| Branch | `main` | `main` |
| Root directory | `backend` | `frontend` |
| Runtime | Python 3.13 | Node.js 24 |
| Install | `pip install -r requirements.txt` | `npm ci` |
| Build | (خالی) | `npm run build` |
| Start | از Procfile (خودکار) | از Procfile (خودکار) |
| Health check path | `/health` | `/` |

بعد از ساخت `jbstore-api`: صفحه‌ی **Processes** → `worker` از «From your Procfile» → **Add**.

### ۲) دیتابیس و Redis (CLI)
```bash
altr postgres create jbstore-db --region eu
altr valkey create jbstore-cache --region eu --size 64mb
altr postgres attach jbstore-db jbstore-api      # DATABASE_URL, PG*
altr valkey attach jbstore-cache jbstore-api     # REDIS_URL, REDIS_*
```

### ۳) متغیرها (CLI — هرگز در گیت نگذارید)
`jbstore-api` (فایل محلی خارج از مخزن، مثلاً `api.env`، سپس `altr env set jbstore-api --file api.env`):

| متغیر | مقدار |
|---|---|
| `APP_ENV` | `production` (با پنل پیامک) — یا موقتاً `development` تا کد OTP در `altr logs` دیده شود |
| `SECRET_KEY`, `JWT_SECRET_KEY`, `BOT_INTERNAL_TOKEN` | رشته‌ی تصادفی ≥ ۳۲ کاراکتر |
| `DATA_ENCRYPTION_KEY` | کلید Fernet (`python -c "from cryptography.fernet import Fernet;print(Fernet.generate_key().decode())"`) — ثابت نگه دارید |
| `ADMIN_PATH` | اسلاگ غیرقابل‌حدس ≥ ۱۲ کاراکتر (همان مقدار در `jbstore-web`) |
| `SITE_URL`, `CORS_ORIGINS` | آدرس `jbstore-web`، مثلاً `https://jbstore-web.go.altare.global` |
| `DOMAIN` | دامنه‌ی سایت |
| `DB_POOL_SIZE` | `3` (پلن رایگان Postgres حداکثر ۲۵ اتصال دارد؛ API و ورکر هر کدام تا ۲× این عدد) |
| `UPLOAD_DIR` | مسیر قابل‌نوشتن داخل اپ برای فایل‌های آپلودی |
| پرداخت/پیامک/تأمین‌کننده | `ZARINPAL_MERCHANT_ID`، `SMS_PROVIDER` و `MELIPAYAMAK_*`/`SMS_API_KEY`، `IRMARKET_API_KEY` … (اختیاری؛ بدون آن‌ها قابلیت خاموش است) |

`jbstore-web`:

| متغیر | مقدار |
|---|---|
| `BACKEND_INTERNAL_URL` | `http://jbstore-api.<team>.internal:<PORT اپ API>` (`altr network servers`) |
| `SITE_URL` | آدرس عمومی سایت |
| `ADMIN_PATH` | همان مقدار API |

`BACKEND_INTERNAL_URL` در زمان بیلد Next خوانده می‌شود؛ بعد از تغییرش یک دیپلوی تازه لازم است (`altr env set` خودش دیپلوی می‌کند).

### ۴) مالک (یک‌بار)
مهاجرت‌ها در شروع هر دیپلوی خودکار اجرا می‌شوند. اولین owner فقط از شِل ساخته می‌شود — از هر جایی که به دیتابیس دسترسی دارد:
```bash
cd backend && DATABASE_URL="$(altr postgres url jbstore-db)" REDIS_URL="$(altr valkey url jbstore-cache)" \
  <سایر کلیدهای تولید> python -m scripts.create_owner 09xxxxxxxxx
```
ورود ادمین: `https://<site>/<ADMIN_PATH>/` → OTP موبایل → ثبت اجباری TOTP.

## روزمره
```bash
git push origin main          # دیپلوی خودکار هر دو اپ (Deploy automatically)
altr deploy jbstore-api       # دیپلوی دستی آخرین کامیت GitHub
altr logs jbstore-api --since 1h --grep error
altr env set jbstore-api KEY=value
altr postgres backups ls jbstore-db
```
- بیلد ناموفق چیزی را تغییر نمی‌دهد؛ نسخه‌ی قبلی سرویس می‌دهد. Roll back از **Deployments → History**.
- پیش از عمومی کردن: چک‌لیست سرور در `security-audit` (هدرهای امنیتی، محدودیت حجم بدنه، بستن `/api/v1/bot/` در لبه).
