# سرویس ارسال ایمیل در Runtime مستقل JB-Store

این سند معماری هدف سرویس ایمیل مستقل را ثبت می‌کند. فرستندهٔ ایمیل‌های تأیید، Runtime جدید `JB-Store-Mail` است؛ Gmail در هیچ بخش ارسال‌کننده نیست و Cloudflare فقط در صورت استفاده، DNS را مدیریت می‌کند.

## معماری

```text
FastAPI / JB-Store
   │ HTTPS POST /send
   │ Authorization: Bearer <MAIL_HTTP_TOKEN>
   ▼
JB-Store-Mail Runtime
   │ mail_http_shim.py روی loopback
   │ sendmail -oi -t
   ▼
Postfix + OpenDKIM
   │ ارسال خروجی به MX مقصد
   ▼
صندوق ایمیل کاربر
```

- دامنهٔ فرستنده: `auth.shahroozjb.ir`
- آدرس فرستندهٔ ثابت: `no-reply@auth.shahroozjb.ir`
- تولید، هش، انقضا و اعتبارسنجی کد تأیید: Backend اصلی
- ارسال، صف محلی و تحویل SMTP: Runtime ایمیل
- Gmail و هر Relay متعلق به حساب شخصی در مسیر استفاده نمی‌شود.

## قرارداد HTTP

```text
GET  /healthz
POST /send
```

بدنهٔ `POST /send`:

```json
{
  "to": "user@example.com",
  "subject": "تأیید ایمیل",
  "text": "متن ساده",
  "html": "<p>متن HTML</p>",
  "delivery_key": "email-verification:123"
}
```

Shim فرستنده را از payload قبول نمی‌کند و همیشه `no-reply@auth.shahroozjb.ir` را stamp می‌کند. مقدار `From` از Gmail یا دامنهٔ دیگر باعث توقف خودکار سرویس می‌شود.

پاسخ‌ها:

| وضعیت | معنی |
|---|---|
| 200 | پیام به صف محلی تحویل شد |
| 400 | payload نامعتبر |
| 401 | Bearer token نادرست |
| 413 | پیام بزرگ‌تر از حد مجاز |
| 429 | محدودیت نرخ |
| 502 | Postfix یا sendmail پیام را نپذیرفت |

## تنظیم Backend

فقط در Secret/Environment امن Runtime اصلی:

```dotenv
MAIL_SENDER_DOMAIN=auth.shahroozjb.ir
MAIL_TRANSPORT=http
MAIL_HTTP_URL=https://<jb-store-mail-public-host>/send
MAIL_HTTP_TOKEN=<random-shared-secret>
MAIL_HTTP_FROM=JB Store <no-reply@auth.shahroozjb.ir>
```

`MAIL_HTTP_TOKEN` باید تصادفی و حداقل ۳۲ کاراکتر باشد و هرگز در Git، لاگ یا چت قرار نگیرد.

## تنظیم Shim

```dotenv
# The Runtime HTTPS ingress must reach this listener.
SHIM_LISTEN=0.0.0.0
SHIM_PORT=8025
SHIM_FROM_NAME=جی‌بی استور
SHIM_FROM_ADDR=no-reply@auth.shahroozjb.ir
SHIM_SENDER_DOMAIN=auth.shahroozjb.ir
SHIM_TOKEN_FILE=/etc/jb-mail-http.token
SHIM_SENDMAIL=/usr/sbin/sendmail
```

Shim در شروع سرویس `SHIM_FROM_ADDR` را بررسی می‌کند؛ اگر دامنهٔ آن دقیقاً `auth.shahroozjb.ir` نباشد، سرویس اجرا نمی‌شود.

## پیش‌نیازهای تحویل مستقیم

برای ارسال مستقیم از MTA، Host باید موارد زیر را فراهم کند:

- Static Egress IP
- PTR/rDNS برابر با hostname ایمیل، مانند `mail.auth.shahroozjb.ir`
- خروجی TCP پورت 25
- TLS و hostname هماهنگ با PTR
- DKIM private key فقط روی Runtime
- SPF، DKIM و DMARC معتبر در DNS
- صف پایدار Postfix

اگر Static IP یا PTR فراهم نباشد، شروع MTA روی Runtime به معنی تحویل قابل‌اعتماد به Gmail، Outlook یا سایر مقصدها نیست و نباید به‌عنوان Production-ready علامت‌گذاری شود.

## وضعیت عملیاتی ثبت‌شده

`JB-Store-Mail` اکنون Postfix، OpenDKIM و HTTP shim را با unitهای `enabled` اجرا می‌کند؛ HTTPS ingress روی پورت 8025 فعال است و health check موفق است. Backend اصلی نیز به `/send` متصل شده و Secret مشترک فقط در Environment/File امن قرار دارد.

تست DKIM در مسیر محلی MTA موفق بود و تست Backend → HTTPS shim → `sendmail` نیز HTTP 200 گرفت. بااین‌حال، Host فعلی خروجی TCP/25 به MX خارجی را بعد از اتصال بدون greeting قطع می‌کند؛ پیام‌های خارجی در Postfix deferred می‌شوند. تا فراهم‌شدن egress TCP/25، egress ثابت و PTR/rDNS مناسب، تحویل Inbox خارجی Production-ready محسوب نمی‌شود.

هیچ Token یا Secret واقعی در این Repository قرار نگرفته است. برای اجرای همین معماری روی Host دارای TCP/25، اسکریپت بدون Secret در `deploy/mail-vps/bootstrap_mail_host.sh` و دستورهای آن در `deploy/mail-vps/README.md` نگهداری می‌شوند.
