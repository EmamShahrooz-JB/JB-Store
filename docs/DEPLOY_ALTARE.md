# دیپلوی JB-Store روی Altare.gg — فقط با اتصال GitHub

کل فروشگاه (فرانت Next.js + API فست‌اِی‌پی‌آی + ورکر صف) **یک اپ** از **ریشه‌ی مخزن** است. در کنسول فقط مخزن را انتخاب کنید؛
Root directory، دستورها و متغیرهای build لازم نیست دستی پر شوند. هر push روی `main` خودکار دیپلوی می‌شود.
منبع: مستندات رسمی — https://docs.altare.gg/apps ، /databases/postgres ، /databases/valkey ، /cli/reference

## چطور کار می‌کند

| فایل در ریشه | نقش |
|---|---|
| `package.json` | Altare ریشه را پروژه‌ی **Node.js** تشخیص می‌دهد: `npm ci` → `npm run build` → `npm start` |
| `Procfile` | `web: node deploy/altare/start.mjs` (فرمان شروع، طبق مستندات Altare) |
| `deploy/altare/build.mjs` | ۱) Python 3.13.18 ثابت با بررسی SHA-256 (python-build-standalone)  ۲) وابستگی‌های بک‌اند در `.altare/pydeps`  ۳) `npm ci` و `next build` فرانت |
| `deploy/altare/start.mjs` | مهاجرت `alembic upgrade head` ← API روی `127.0.0.1:8000` (خصوصی) ← ورکر ← Next روی `$PORT` (تنها پورت عمومی). API و ورکر در صورت توقف با back-off دوباره بالا می‌آیند. |

- مرورگر فقط با Next حرف می‌زند؛ Next مسیرهای `/api`، `/uploads` و `/health` را داخل همان اپ به API می‌دهد.
- `DATABASE_URL` و `REDIS_URL` که Altare با «Connect» می‌دهد (`postgresql://…?sslmode=require` و `rediss://…`) مستقیماً
  کار می‌کنند؛ `backend/app/core/config.py` آن‌ها را به فرم asyncpg و TLS مناسب تبدیل می‌کند. آدرس‌های قبلی بدون تغییر کار می‌کنند.
- `JB_API_PORT` (پیش‌فرض 8000) فقط در صورت لزوم؛ اگر عوضش کردید `BACKEND_INTERNAL_URL` را هم پیش از build بدهید.

## راه‌اندازی یک‌باره

1. **کنسول:** https://console.altare.gg/apps/new → GitHub repository → مخزن `JB-Store` → Branch `main` → Region فرانکفورت → Create.
   (Root directory را خالی بگذارید.) پیشنهاد: Resources ≥ 2 GB حافظه، Health check path برابر `/health`.
2. **دیتابیس و Redis:**
   ```bash
   altr postgres create jbstore-db --region eu
   altr valkey create jbstore-cache --region eu --size 64mb
   altr postgres attach jbstore-db jb-store      # DATABASE_URL و PG*
   altr valkey attach jbstore-cache jb-store     # REDIS_URL و REDIS_*
   ```
3. **متغیرها** (در فایلی خارج از مخزن، سپس `altr env set jb-store --file app.env` — هرگز در گیت):

| متغیر | مقدار |
|---|---|
| `APP_ENV` | `production` (با پنل پیامک) — یا موقتاً `development` تا کد OTP در `altr logs` دیده شود |
| `SECRET_KEY`, `JWT_SECRET_KEY`, `BOT_INTERNAL_TOKEN` | رشته‌ی تصادفی ≥ ۳۲ کاراکتر |
| `DATA_ENCRYPTION_KEY` | کلید Fernet — ثابت نگه دارید (رمزگذاری TOTP و داده‌ی تحویل) |
| `ADMIN_PATH` | اسلاگ غیرقابل‌حدس ≥ ۱۲ کاراکتر — آدرس پنل: `https://<site>/<ADMIN_PATH>/` |
| `SITE_URL`, `CORS_ORIGINS`, `DOMAIN` | آدرس عمومی اپ، مثلاً `https://jb-store.go.altare.global` |
| `DB_POOL_SIZE` | `3` (Postgres رایگان ۲۵ اتصال دارد؛ API و ورکر هر کدام تا ۲× این عدد) |
| `UPLOAD_DIR` | اختیاری؛ پیش‌فرض `/data/uploads` اگر قابل‌نوشتن باشد، وگرنه `backend/var/uploads` |
| پرداخت/پیامک/تأمین‌کننده | `ZARINPAL_MERCHANT_ID`، `SMS_PROVIDER` و `MELIPAYAMAK_*` یا `SMS_API_KEY`، `IRMARKET_API_KEY` … (اختیاری) |

4. **اولین مالک** (یک‌بار، از هر جایی که به دیتابیس دسترسی دارد؛ همان کلیدهای تولید):
   ```bash
   cd backend && DATABASE_URL="$(altr postgres url jbstore-db)" REDIS_URL="$(altr valkey url jbstore-cache)" \
     python -m scripts.create_owner 09xxxxxxxxx
   ```

## روزمره
```bash
git push origin main                       # دیپلوی خودکار
altr deploy jb-store                       # دیپلوی دستی آخرین کامیت GitHub
altr logs jb-store --since 1h --grep error # خطوط با پیشوند [api] [worker] [web] [jb-start]
altr env set jb-store KEY=value            # تغییر متغیر (خودش دوباره دیپلوی می‌کند)
altr postgres backups ls jbstore-db
```
- بیلد ناموفق چیزی را تغییر نمی‌دهد؛ نسخه‌ی قبلی سرویس می‌دهد. Roll back از **Deployments → History**.
- اجرای محلی همین مسیر: `npm ci && npm run build && PORT=3000 npm start` در ریشه.

## حالت جایگزین: دو اپ جدا
`backend/Procfile` (web + worker) و `frontend/Procfile` برای وقتی است که بخواهید API و فرانت را دو اپ جدا با Root directory
`backend` و `frontend` بسازید؛ آن‌وقت `BACKEND_INTERNAL_URL=http://<api>.<team>.internal:<PORT>` را برای فرانت پیش از build بدهید.

## پیش از عمومی کردن
چک‌لیست بخش ۶ گزارش امنیتی: هدرهای امنیتی (HSTS/CSP)، محدودیت حجم بدنه و rate limit تیکت، بستن `/api/v1/bot/` در لبه.

## اجرای ربات‌ها در همان برنامه

راهنمای [ربات‌ها](BOTS.md) متغیرهای `BOTS_ENABLED`، توکن‌ها و allowlist جداگانه را توضیح می‌دهد. Supervisor پس از API دو worker خصوصی را در همان برنامه راه‌اندازی می‌کند؛ Root directory و توپولوژی استقرار تغییر نمی‌کند. مسیر `/api/v1/bot/` عمومی نشود.
