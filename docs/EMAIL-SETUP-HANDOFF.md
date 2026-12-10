# Email Setup Handoff

**تاریخ ثبت:** 2026-12-10  
**هدف:** ارسال ایمیل‌های JB-Store با فرستنده `no-reply@auth.shahroozjb.ir`

## تصمیم معماری

برای Production، ارسال مستقیم از یک MTA روی Runta انتخاب نشد. مسیر پیشنهادی و کم‌ریسک:

```text
JB-Store Backend → Email Gateway روی JB-Store-Mail → Cloudflare Email Service SMTP
```

تنظیمات Cloudflare SMTP:

```text
Host: smtp.mx.cloudflare.net
Port: 465
TLS: implicit TLS / SMTPS
Username: api_token
Password: Cloudflare API Token با Account → Email Sending → Edit
From: no-reply@auth.shahroozjb.ir
```

توکن فعلی DNS برای ارسال ایمیل کافی نیست؛ مجوز Email Sending ندارد.

## وضعیت Runtime ایمیل

- Runtime: `JB-Store-Mail`
- Runtime ID: `01a2606c-724b-7ab3-a2fc-35bccffe9ae9`
- وضعیت هنگام بررسی: `running`
- Image: `clean`
- منابع: 1 vCPU، 1 GiB RAM، دیسک 32 GiB
- MTA نصب‌شده: ندارد
- Ingress عمومی: ندارد
- Environment و Secretهای Runtime: برای سرویس ایمیل تنظیم نشده‌اند
- هیچ ایمیلی از این Runtime ارسال نشده است.

تست شبکه نشان داد خروجی TCP به پورت‌های 25، 465 و 587 ممکن است، اما IP خروجی Runta PTR قابل‌اعتماد و ثابتِ تأییدشده ندارد؛ بنابراین Direct-to-MX برای Production مناسب فرض نشده است.

## وضعیت Cloudflare و DNS

- Zone `shahroozjb.ir` فعال است.
- بررسی Cloudflare فقط Read-only بود؛ هیچ DNS Recordای ایجاد، حذف یا ویرایش نشد.
- برای `auth.shahroozjb.ir` رکوردهای زیر از قبل دیده شدند:
  - SPF
  - DKIM با selector `mail`
  - DMARC با سیاست `p=none`
- رکورد A/CNAME و MX برای `auth.shahroozjb.ir` در زمان بررسی وجود نداشتند.
- SPF موجود IP `23.109.214.191` را مجاز می‌کند؛ این IP به‌عنوان SMTP Server فعال و دارای TLS/PTR معتبر تأیید نشد.

برای Cloudflare Email Service باید دامنه از مسیر Email Service → Email Sending → Onboard Domain فعال شود تا رکوردهای اختصاصی Bounce/SPF/DKIM آن سرویس تولید و تأیید شوند. رکوردهای فعلی نباید بدون مقایسه با مقادیر Cloudflare حذف یا جایگزین شوند.

## Secret و امنیت

- یک Secret با نام `CLOUDFLARE_API_TOKEN` برای بررسی در Secret Store Runta قرار گرفته بود؛ مقدار آن در این فایل یا Repository ثبت نشده است.
- مقدار توکن در گفتگو افشا شده و باید در Cloudflare **Revoke** شود.
- Rule موقت تزریق Header به Cloudflare API پس از پایان بررسی حذف شد.
- هیچ Token، API key، SMTP password، DKIM private key یا SSH private key در Repository قرار نگرفته است.

## مراحل باقی‌مانده

1. توکن DNS افشاشده را در Cloudflare Revoke کنید و Secret متناظر را از Secret Store حذف کنید.
2. در Cloudflare، `auth.shahroozjb.ir` را در Email Service → Email Sending onboard کنید.
3. یک توکن جداگانه بسازید:
   - Account → Email Sending → Edit، فقط برای Account مربوطه
   - در صورت نیاز به مدیریت DNS: Zone → Zone → Read و Zone → DNS → Edit، فقط برای Zone `shahroozjb.ir`
   - بدون All accounts و بدون All zones
4. توکن جدید را با نام Secret زیر در Secret Store قرار دهید، بدون ارسال مقدار در چت:

```text
CLOUDFLARE_EMAIL_API_TOKEN
```

5. روی `JB-Store-Mail` یک Email Gateway امن با Bearer/HMAC، health check، idempotency و rate limit مستقر شود.
6. Gateway با SMTP Cloudflare روی پورت 465 تنظیم شود.
7. Backend اصلی با `MAIL_HTTP_URL` و `MAIL_HTTP_TOKEN` به Gateway متصل شود؛ Secretها فقط در Environment امن بمانند.
8. پس از تست کنترل‌شده، ارسال verification و recovery فعال شود.

## وضعیت GitHub

- Branch: `main`
- Remote: مخزن اصلی JB-Store
- تغییرات این handoff در Git commit و به `origin/main` push شدند.
- Secretهای Runtime، Cloudflare و Runta عمداً در GitHub ذخیره نشده‌اند.
