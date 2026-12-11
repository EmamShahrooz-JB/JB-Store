# Email Setup Handoff

**آخرین به‌روزرسانی:** 2026-12-10
**هدف:** ارسال ایمیل‌های JB-Store با فرستندهٔ ثابت `no-reply@auth.shahroozjb.ir`
**وضعیت پذیرش:** زیرساخت و handoff کامل است؛ تحویل مستقیم به صندوق خارجی به‌دلیل مسدودبودن egress TCP/25 در Host هنوز Production-ready تأیید نشده است.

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

## وضعیت عملیاتی Runtime ایمیل

- Runtime: `JB-Store-Mail`
- Runtime ID: `01a2606c-724b-7ab3-a2fc-35bccffe9ae9`
- Postfix: `active` و `enabled`
- OpenDKIM: `active` و `enabled` با کاربر اختصاصی `opendkim` روی `127.0.0.1:8891`
- HTTP shim: `active` و `enabled` روی `0.0.0.0:8025`؛ ارسال‌کنندهٔ ثابت `no-reply@auth.shahroozjb.ir`
- HTTPS ingress: `https://8025-01a2606c-724b-7ab3-a2fc-35bccffe9ae9.runta.dev`
- `GET /healthz`: موفق، HTTP 200
- `POST /send` از Backend اصلی: موفق، HTTP 200 و تحویل به صف محلی Postfix
- امضای DKIM در تست محلی MTA مشاهده شد.
- Backend اصلی `JB-Store` با `MAIL_TRANSPORT=http` و Secret مشترک در Environment امن تنظیم و Restart شده است؛ `config_problems=[]` و health API وضعیت email را فعال گزارش می‌کند.
- تست مجاز به `emam.shahrooz@gmail.com` از مسیر واقعی Backend انجام شد؛ Backend آن را accepted گزارش کرد، اما Postfix در اتصال به MXهای Gmail روی TCP/25 greeting نگرفت و پیام `deferred` شد. جست‌وجوی Gmail پیام را پیدا نکرد.

این نتایج «پذیرش در MTA محلی» را ثابت می‌کنند، نه تحویل نهایی به Inbox خارجی.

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

رکوردهای لازم برای معماری فعلی در Zone `shahroozjb.ir` ثبت و با DNS-over-HTTPS بررسی شده‌اند:

- `A auth.shahroozjb.ir` به egress فعلی Runtime اشاره می‌کند.
- `A mail.auth.shahroozjb.ir` به همان egress فعلی اشاره می‌کند و Cloudflare proxy روی آن خاموش است.
- `MX auth.shahroozjb.ir` به `mail.auth.shahroozjb.ir` اشاره می‌کند.
- SPF در apex یک رکورد واحد دارد و IPهای موجود و egress مشاهده‌شده را مجاز می‌کند.
- DKIM با selector `mail` و DMARC با `p=none` منتشر شده‌اند.

اما egress فعلی پایدار/قابل‌تنظیم به‌عنوان Static SMTP IP تأیید نشده و اتصال خروجی TCP/25 به MXهای خارجی بعد از connect بدون greeting قطع می‌شود؛ Postfix پیام‌های خارجی را `deferred` می‌کند. بنابراین هیچ تحویل خارجی موفق ادعا نمی‌شود.

برای Direct-to-MX باید Host برای `JB-Store-Mail` خروجی TCP/25 واقعی، egress ثابت و PTR/rDNS هماهنگ با `mail.auth.shahroozjb.ir` فراهم کند. تغییر DNS به‌تنهایی این محدودیت شبکه را رفع نمی‌کند.

## Secret و امنیت

- مقدار `MAIL_HTTP_TOKEN` فقط در Environment امن `JB-Store` و فایل محافظت‌شدهٔ `/etc/jb-mail-http.token` در `JB-Store-Mail` قرار دارد؛ مقدار خام آن در Repository، Workspace، لاگ یا پاسخ‌ها چاپ نشده است.
- Secret `CLOUDFLARE_API_TOKEN` در Secret Store موجود است و برای مسیر ارسال ایمیل استفاده نمی‌شود؛ این کار آن را Revoke نکرده است. حذف یا Revoke آن باید جداگانه و با تصمیم مالک انجام شود.
- Rule Cloudflare فقط برای عملیات DNS/API است و هیچ Email Sending API یا Cloudflare Email Service در مسیر ارسال وجود ندارد.
- هیچ Token، API key، SMTP password، DKIM private key یا SSH private key در Repository قرار نگرفته است.

## موارد لازم برای تکمیل پذیرش نهایی

1. برای خود `JB-Store-Mail` از Host/شبکه‌ای استفاده شود که خروجی TCP/25 واقعی به MXهای خارجی را مسدود نکند.
2. یک egress ثابت و PTR/rDNS برابر `mail.auth.shahroozjb.ir` فراهم و سپس SPF را با IP نهایی بازبینی کنید.
3. پس از رفع محدودیت شبکه، یک ایمیل کنترل‌شده به صندوق واقعی و مجاز ارسال و دریافت آن، هدر `From`، `DKIM-Signature` و نتیجهٔ SPF/DKIM/DMARC بررسی شود.

این موارد نیازمند تغییر Host/network هستند؛ Gmail، Cloudflare Email Service و هر fallback نباید برای دورزدن این مانع اضافه شوند. کد Backend، تولید/اعتبارسنجی کد و مسیر HTTP آماده است. راه‌حل اجرایی مهاجرت روی VPS در `deploy/mail-vps/bootstrap_mail_host.sh` و `deploy/mail-vps/README.md` ذخیره شده است؛ token را فقط از فایل امن می‌خواند و چاپ نمی‌کند.

## وضعیت GitHub

- Branch: `main`
- Secretهای Runtime، Cloudflare و Runta عمداً در GitHub ذخیره نمی‌شوند.
- این فایل باید همراه کد نگهداری شود تا معماری ارسال دوباره به Gmail یا Provider دیگر برنگردد.
