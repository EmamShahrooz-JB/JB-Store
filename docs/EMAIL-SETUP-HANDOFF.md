# Email Setup Handoff

**تاریخ ثبت:** 2026-12-10  
**هدف:** ارسال ایمیل‌های JB-Store با فرستندهٔ ثابت `no-reply@auth.shahroozjb.ir`

## تصمیم معماری نهایی

فرستندهٔ ایمیل، Runtime مستقل `JB-Store-Mail` است. Gmail و Cloudflare Email Service در مسیر ارسال‌کننده نیستند. Cloudflare فقط در صورت استفاده برای DNS دامنه به کار می‌رود.

```text
JB-Store Backend
  تولید و اعتبارسنجی کد تأیید
          ↓ HTTPS /send
JB-Store-Mail Runtime
  HTTP shim → Postfix/OpenDKIM محلی
          ↓ SMTP خروجی به MX مقصد
صندوق ایمیل کاربر
```

Backend اصلی مالک کد تأیید، هش، TTL، cooldown و validation باقی می‌ماند. Runtime ایمیل فقط پیام را از طریق shim دریافت می‌کند و به MTA محلی می‌سپارد.

## تغییرات کد

- `MAIL_TRANSPORT` پیش‌فرض به `http` تغییر کرده است.
- `MAIL_SENDER_DOMAIN` با مقدار پیش‌فرض `auth.shahroozjb.ir` اضافه شده است.
- From پیش‌فرض `JB Store <no-reply@auth.shahroozjb.ir>` است.
- Backend هر `MAIL_HTTP_FROM` خارج از `auth.shahroozjb.ir` را رد می‌کند.
- `smtp.gmail.com` و `smtp.googlemail.com` در مسیر SMTP مستقیم رد می‌شوند.
- Shim نیز `SHIM_FROM_ADDR` را هنگام شروع بررسی می‌کند و فقط دامنهٔ `auth.shahroozjb.ir` را می‌پذیرد.
- هیچ payloadای نمی‌تواند From را تغییر دهد.
- تست‌های transport برای جلوگیری از بازگشت ناخواسته به Gmail اضافه/اصلاح شده‌اند.

## وضعیت Runtime ایمیل

- Runtime: `JB-Store-Mail`
- Runtime ID: `01a2606c-724b-7ab3-a2fc-35bccffe9ae9`
- وضعیت هنگام بررسی: `running`
- Image: `clean`
- منابع: 1 vCPU، 1 GiB RAM، دیسک 32 GiB
- MTA نصب‌شده در زمان آخرین بررسی: ندارد
- Ingress عمومی در زمان آخرین بررسی: ندارد
- هیچ ایمیلی از این Runtime ارسال نشده است.

## تنظیمات موردنیاز

در Backend/API:

```dotenv
MAIL_SENDER_DOMAIN=auth.shahroozjb.ir
MAIL_TRANSPORT=http
MAIL_HTTP_URL=https://<jb-store-mail-host>/send
MAIL_HTTP_TOKEN=<random-shared-secret>
MAIL_HTTP_FROM=JB Store <no-reply@auth.shahroozjb.ir>
```

در Runtime ایمیل:

```dotenv
SHIM_FROM_ADDR=no-reply@auth.shahroozjb.ir
SHIM_SENDER_DOMAIN=auth.shahroozjb.ir
SHIM_TOKEN_FILE=/etc/jb-mail-http.token
```

Secret واقعی در GitHub، چت، لاگ یا Workspace قرار نمی‌گیرد.

## DNS و تحویل مستقیم

- Zone `shahroozjb.ir` فعال است.
- رکوردهای SPF، DKIM با selector `mail` و DMARC برای `auth.shahroozjb.ir` از قبل دیده شدند.
- بررسی Cloudflare فقط Read-only بود؛ هیچ DNS Recordای توسط این کار ایجاد، حذف یا ویرایش نشد.
- SPF فعلی IP `23.109.214.191` را مجاز می‌کند؛ آن IP در بررسی به‌عنوان SMTP Server فعال با TLS/PTR معتبر تأیید نشد.
- خروجی Runtime جدید در بررسی IP `34.26.187.137` داشت و PTR آن hostname عمومی بود؛ Static بودن و PTR قابل‌تنظیم برای Production هنوز تأیید نشده است.

برای Direct-to-MX، Static Egress IP، PTR/rDNS برابر hostname ایمیل، خروجی پورت 25، DKIM private key و صف پایدار MTA لازم است. تا زمان تأیید این موارد، تحویل Production قابل تضمین نیست.

## Secret و امنیت

- Secret قبلی با نام `CLOUDFLARE_API_TOKEN` برای بررسی DNS در Secret Store Runta قرار گرفته بود؛ مقدار آن در Repository ثبت نشده است.
- مقدار آن Token در گفتگو افشا شد و باید در Cloudflare Revoke شود.
- Rule موقت تزریق Header به Cloudflare API پس از هر بررسی حذف شده است.
- هیچ Token، API key، SMTP password، DKIM private key یا SSH private key در Repository قرار نگرفته است.

## مراحل باقی‌مانده

1. روی `JB-Store-Mail` Postfix، OpenDKIM و `tools/mail_http_shim.py` را deploy کنید.
2. فقط HTTPS endpoint امن `/send` را برای Backend publish کنید.
3. یک `MAIL_HTTP_TOKEN` تصادفی در Secretهای Backend و Runtime قرار دهید.
4. Static Egress و PTR/rDNS را از Host تأیید کنید.
5. SPF/DKIM/DMARC را دقیقاً مطابق MTA و IP واقعی بررسی کنید؛ SPF دوم نسازید.
6. Backend را با `MAIL_TRANSPORT=http` به Runtime متصل کنید.
7. با `python -m app.email_check` health check بگیرید و سپس فقط یک ایمیل تست به نشانی مجاز ارسال کنید.
8. ارسال email verification را در محیط Production فعال کنید.

## وضعیت GitHub

- Branch: `main`
- Secretهای Runtime، Cloudflare و Runta عمداً در GitHub ذخیره نمی‌شوند.
- این فایل باید همراه کد نگهداری شود تا معماری ارسال دوباره به Gmail یا Provider دیگر برنگردد.
