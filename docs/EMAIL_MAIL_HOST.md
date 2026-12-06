# ارسال ایمیل از میل‌سرور اختصاصی

این سند مسیر واقعی ارسال ایمیل تراکنشی جی‌بی استور را توصیف می‌کند: هیچ سرویس
ایمیلی بیرونی (Gmail یا غیره) در مسیر ارسال نیست.

## معماری

```
FastAPI (JB-Store)
   │  POST https://t-fspavuhs.go.altare.global/send
   │  Authorization: Bearer <token>       JSON: {to, subject, text, html, delivery_key}
   ▼
Altare quick tunnel  ──►  mail_http_shim.py  (127.0.0.1:8025 روی JB-Store-SendMail)
                              │  sendmail -oi -t  (stdlib، بدون کتابخانهٔ خارجی)
                              ▼
                          Postfix ──► OpenDKIM (milter 8891) ──► MX گیرنده
```

* دامنهٔ ایمیل: `auth.shahroozjb.ir` — آدرس فرستنده: `noreply@auth.shahroozjb.ir`.
* میزبان: `JB-Store-SendMail` (IP `23.109.214.191`)، `myhostname = mail.auth.shahroozjb.ir`.
* DNS: `SPF ip4:23.109.214.191 ~all` · DKIM `s=mail` · DMARC `p=none` — هر سه در Gmail `pass`.

## چرا شیم و تانل؟

میزبان ایمیل هیچ پورت ورودی عمومی ندارد و از داخل شبکه هم SMTP به آن نمی‌رسد؛
پس اپ پیام رندرشده را روی HTTPS به شیم می‌فرستد و شیم آن را به `sendmail` محلی
می‌سپارد. نتیجه: Postfix و امضای DKIM در مسیر می‌مانند و اعتبارسنجی گیرنده
(SPF/DKIM/DMARC) دست‌نخورده است.

## تنظیمات اپ

| متغیر | مقدار |
| --- | --- |
| `MAIL_TRANSPORT` | `http` |
| `MAIL_HTTP_URL` | `https://t-fspavuhs.go.altare.global/send` |
| `MAIL_HTTP_TOKEN` | محتوای `/etc/jb-mail-http.token` روی میزبان ایمیل (۶۴ کاراکتر hex) |
| `MAIL_HTTP_FROM` | `جی‌بی استور <noreply@auth.shahroozjb.ir>` |

`MAIL_TRANSPORT=smtp` (پیش‌فرض) رفتار قبلی را حفظ می‌کند؛ برگشت به آن با یک متغیر
انجام می‌شود و هیچ کد اپی تغییر نمی‌کند.

## نگاشت خطاها

| پاسخ شیم | کد داخلی | تلاش مجدد |
| --- | --- | --- |
| 200 | — (`provider_message_id` برمی‌گردد) | — |
| 401 | `mail_http_unauthorized` | نه (توکن اشتباه است) |
| 400/422 | `mail_http_rejected` | نه |
| 429 | `mail_http_rate_limited` | بله (`Retry-After`) |
| 5xx | `mail_http_unavailable` | بله |
| شبکه/TLS | `mail_http_unreachable` | بله |

هیچ‌کدام `uncertain` علامت نمی‌خورند: شیم فقط وقتی 200 می‌دهد که `sendmail` با
موفقیت پیام را تحویل صف داده باشد، پس تلاش مجدد پیام تکراری نمی‌سازد.

## شناسهٔ پیام و idempotency

`send()` کلید `delivery_key` را در `email_delivery_receipts` نگه می‌دارد. شیم
`Message-ID` خودش را می‌سازد (Date/Message-ID کلاینت عمداً پذیرفته نمی‌شود) و آن را
برمی‌گرداند؛ اپ همان شناسه را در ردیف رسید ذخیره می‌کند تا تکرار همان درخواست
همان مقدار را برگرداند و ایمیل دوم ارسال نشود.

## راه‌اندازی مجدد میزبان

```bash
altr ssh JB-Store-SendMail -- /usr/local/bin/jb-store-mail-up.sh
```

اسکریپت idempotent است و به‌ترتیب: milter تازه، Postfix، شیم روی `127.0.0.1:8025` و
تانل `altr tunnel 8025` را بالا می‌آورد. اگر هر کدام از قبل در حال اجرا باشند،
دوباره ساخته نمی‌شوند.

## پایداری آدرس تانل

تانل سریع Altare برای همان پورت روی همان ماشین، همان آدرس را دوباره می‌دهد؛ پس
`MAIL_HTTP_URL` بعد از ری‌استارت تغییر نمی‌کند. اگر روزی آدرس عوض شد (تغییر پورت،
ماشین دیگر، یا حذف تانل با `altr tunnel rm`)، مقدار `MAIL_HTTP_URL` را به‌روز کنید.

بررسی سلامت در دو نقطه:

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://t-fspavuhs.go.altare.global/healthz   # 200
altr ssh JB-Store-SendMail -- 'grep status=sent /var/log/mail.log | tail -3'
```

## آزمون‌ها

`backend/tests/test_mail_http_transport.py` — سرور HTTP لوکال جای شیم می‌نشیند و
قرارداد را تثبیت می‌کند: نگاشت 401/400/422/429/5xx، خطای شبکه، بررسی سلامت، و
اعتبارسنجی تنظیمات بدون هیچ credential SMTP.

## تحویل‌پذیری: آنچه اندازه‌گیری شد

پنج ایمیل آزمایشی به `emam.shahrooz@gmail.com` رفت و هدر Gmail برای همه یکسان بود:

```
spf=pass  dkim=pass (header.s=mail)  dmarc=pass (p=NONE)
```

اما جای رسیدن متفاوت بود:

| پیام | نتیجه |
| --- | --- |
| قالب واقعی تأیید ایمیل («کد تأیید ایمیل جی‌بی استور») | `INBOX` + `IMPORTANT` |
| متن سادهٔ آزمایشی با عبارت «پوشهٔ هرزنامه را بررسی کنید» | `SPAM` |
| متن انگلیسی کوتاه («HTTP transport»، «shim loopback test») | `SPAM` |

یعنی **احراز هویت مشکل نیست**؛ اعتبار دامنه و محتوا تعیین‌کننده است. سه اقدام بعدی:

1. در متن‌های آزمایشی از کلمهٔ «spam/هرزنامه» استفاده نکنید؛ همین عبارت در قالب
   اپراتوری وجود دارد و یکی از دلایل فیلتر شدن است.
2. چند هفته ارسال کم‌حجم و واقعی (فقط ایمیل تأیید) تا اعتبار IP و دامنه ساخته شود؛
   ارسال انبوه آزمایشی در این مرحله اعتبار را خراب می‌کند.
3. پس از تثبیت، `DMARC` را از `p=none` به `p=quarantine` ببرید و گزارش‌ها را با
   `rua` بپایید.

ایمیل‌های آزمایشی فیلترشده به‌صورت دستی از `SPAM` به `INBOX` منتقل شدند تا طبقه‌بند
Gmail برای این فرستنده سیگنال مثبت بگیرد.
