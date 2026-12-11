# دیپلوی JB-Store روی Render (محیط موقت توسعه)

این سند جای `DEPLOY_ALTARE.md` را **موقتاً** می‌گیرد: همان اپ، همان توپولوژی (یک سرویس که Next + API + ورکر را با هم بالا می‌آورد)، فقط میزبان عوض شده. فایل `render.yaml` در ریشهٔ مخزن همه‌چیز را تعریف می‌کند.

## چه چیزی ساخته می‌شود

| منبع | نوع | نقش |
|---|---|---|
| `jb-store` | Web Service (Node) | `npm run build` → `deploy/altare/build.mjs` (پایتون ۳.۱۳ ثابت + وابستگی‌ها + `next build`) و `npm start` → `deploy/altare/start.mjs` (مهاجرت → API روی `127.0.0.1:8000` → ورکر → Next روی `$PORT`) |
| `jbstore-db` | Postgres | همان `DATABASE_URL` که کد انتظار دارد |
| `jbstore-cache` | Key Value (Redis) | همان `REDIS_URL`؛ فقط شبکهٔ داخلی |

`/health` مسیر health check است و Next آن را به API پروکسی می‌کند.

## راه‌اندازی (یک‌بار)

1. در Render: **New → Blueprint** → مخزن `JB-Store` را انتخاب کنید. Render فایل `render.yaml` را می‌خواند.
   مخزن خصوصی است، پس اول باید GitHub App شرکت Render به حساب `EmamShahrooz-JB` وصل شود
   (Dashboard → Account Settings → GitHub → Install / Configure) و دسترسی به همین مخزن داده شود.
2. Render دو متغیر `sync: false` را هنگام ساخت می‌پرسد:

| متغیر | مقدار |
|---|---|
| `ADMIN_PATH` | اسلاگ غیرقابل‌حدس ≥ ۱۲ کاراکتر — آدرس پنل `/<slug>/` |
| `DATA_ENCRYPTION_KEY` | کلید Fernet: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |

`SECRET_KEY`، `JWT_SECRET_KEY` و `BOT_INTERNAL_TOKEN` خودکار ساخته می‌شوند؛ `DATABASE_URL` و `REDIS_URL` هم از منابع همین Blueprint می‌آیند.

> **کلید رمزنگاری:** اگر این دیتابیس تازه است، کلید تازه درست است. اگر روزی همین سرویس را به دیتابیس واقعی وصل کردید، باید **همان** `DATA_ENCRYPTION_KEY` نصب فعلی را بگذارید؛ وگرنه رازهای TOTP و payload تحویل قابل خواندن نیستند. هیچ‌وقت کلید در حال استفاده را عوض نکنید.

3. اگر بعد از اولین بیلد آدرس سرویس چیزی جز `https://jb-store.onrender.com` شد، `SITE_URL`، `CORS_ORIGINS` و `DOMAIN` را همان بگذارید (لینک تأیید ایمیل از `SITE_URL` ساخته می‌شود).
4. اولین مالک را بسازید (از هر ماشینی که به دیتابیس دسترسی دارد):
   ```bash
   cd backend && DATABASE_URL="<External Database URL>" REDIS_URL="<External Key Value URL>" \
     python -m scripts.create_owner 09xxxxxxxxx
   ```

## ایمیل روی Render

Render فرستندهٔ ایمیل نیست و Gmail نیز در مسیر ارسال استفاده نمی‌شود. Backend باید از Runtime مستقل `JB-Store-Mail` با HTTPS shim استفاده کند:

```dotenv
MAIL_SENDER_DOMAIN=auth.shahroozjb.ir
MAIL_TRANSPORT=http
MAIL_HTTP_URL=https://<jb-store-mail-host>/send
MAIL_HTTP_TOKEN=<secret-shared-with-mail-runtime>
MAIL_HTTP_FROM=JB Store <no-reply@auth.shahroozjb.ir>
```

Runtime ایمیل، Postfix و OpenDKIM را روی همان میزبان اجرا می‌کند و `From` را به `no-reply@auth.shahroozjb.ir` محدود نگه می‌دارد. Backend نباید SMTP عمومی باز کند؛ اما خود Runtime ایمیل برای Direct-to-MX به خروجی TCP/25، egress ثابت و PTR/rDNS مناسب نیاز دارد.

در محیط توسعه با `APP_ENV=development` کد OTP در لاگ چاپ می‌شود و ارسال ایمیل/پیامک لازم نیست؛ پس برای «کارهای توسعه» این مورد مانع نیست.

## محدودیت‌های پلن رایگان که باید بدانید

| محدودیت | اثر |
|---|---|
| Web Service رایگان بعد از ~۱۵ دقیقه بی‌کاری می‌خوابد | اولین درخواست بعدی ~۳۰–۶۰ ثانیه صبر می‌کند (برای دمو/توسعه اشکالی ندارد، برای فروشگاه نه) |
| Postgres رایگان ~۳۰ روز بعد از ساخت منقضی می‌شود | قبل از هر دادهٔ واقعی به `basic-256mb` ارتقا دهید |
| بدون دیسک پایدار | فایل‌های آپلودی (`UPLOAD_DIR`) با هر دیپلوی پاک می‌شوند؛ برای نگه‌داشتنشان بخش `disk:` در `render.yaml` را از کامنت دربیاورید (پلن پولی) |
| بیلد پایتون + Next سنگین است | اولین بیلد چند دقیقه طول می‌کشد؛ بیلدهای بعدی سریع‌ترند |

## روزمره

```bash
git push origin main      # با autoDeployTrigger: commit، خودکار دیپلوی می‌شود
```
- لاگ‌ها با پیشوند `[api] [worker] [web] [jb-start]` می‌آیند (Render → Logs).
- Rollback: Render → Deploys → یک دیپلوی قبلی → **Redeploy**.
- اجرای محلی همان مسیر: `npm ci && npm run build && PORT=3000 npm start` در ریشه.

## بازگشت به Altare

هیچ‌چیز در کد به Render وابسته نشده است: `render.yaml` تنها فایل اضافه است و `deploy/altare/*` دست‌نخورده مانده. برای بازگشت کافی است push روی `main` انجام شود و در Altare دکمهٔ Deploy زده شود؛ فقط یادتان باشد `DATA_ENCRYPTION_KEY` و دیتابیس همان محیطی باشد که داده‌اش را می‌خواهید.
