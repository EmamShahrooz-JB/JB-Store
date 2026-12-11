# JB-Store-Mail روی VPS با Direct-to-MX

این مسیر راه‌حل نهایی برای میزبانی است که خروجی SMTP روی TCP/25 را مسدود نمی‌کند.

`JB-Store-Mail` تنها Runtime/MTA باقی می‌ماند:

```text
JB-Store Backend
  HTTPS POST /send
          |
          v
VPS: JB-Store-Mail
  HTTPS nginx + shim
  Postfix + OpenDKIM
          |
          v
  MX مقصد روی TCP/25
```

Gmail و Cloudflare Email Service در این مسیر استفاده نمی‌شوند. Cloudflare در صورت نیاز فقط DNS است.

## پیش‌نیاز قطعی

VPS باید این موارد را داشته باشد:

- IPv4 عمومی ثابت؛
- امکان تنظیم PTR/rDNS روی `mail.auth.shahroozjb.ir`؛
- ورودی و خروجی TCP/25؛
- ورودی TCP/80 و TCP/443 برای HTTPS و تمدید گواهی؛
- Ubuntu/Debian و دسترسی root؛
- کلید DKIM و token فقط در فایل/Secret امن، نه در Git.

Runta Runtime فعلی این پیش‌نیازها را ندارد: ingress آن فقط HTTP(S) است و egress TCP/25 آن قابل استفاده نیست.

## DNS قبل از اجرا

پس از اختصاص IP واقعی VPS، این رکوردها را با مقدار واقعی همان Host تنظیم کنید؛ IP یا DKIM را حدس نزنید:

```text
A     mail.auth.shahroozjb.ir       <VPS_PUBLIC_IPV4>
MX    auth.shahroozjb.ir            10 mail.auth.shahroozjb.ir.
TXT   auth.shahroozjb.ir             v=spf1 ip4:<VPS_PUBLIC_IPV4> ~all
TXT   mail._domainkey.auth...       مقدار public key تولیدشده توسط OpenDKIM
TXT   _dmarc.auth.shahroozjb.ir     v=DMARC1; p=none; rua=mailto:dmarc@auth.shahroozjb.ir; adkim=r; aspf=r; fo=1
```

`mail.auth.shahroozjb.ir` باید بدون Cloudflare proxy باشد. PTR همان IP باید به `mail.auth.shahroozjb.ir` برگردد.

## اجرا

کلید عمومی موجود در Workspace را روی VPS در `authorized_keys` اضافه کنید؛ کلید خصوصی را در چت یا Git قرار ندهید. سپس Repository را روی VPS کپی/clone کنید و token مشترک را از Secret Manager یا فایل mode 600 در اختیار bootstrap قرار دهید:

```bash
sudo install -o root -g root -m 600 /secure/path/jb-mail-http.token /root/jb-mail-http.token
sudo env \
  MAIL_HTTP_TOKEN_FILE=/root/jb-mail-http.token \
  MAIL_HTTP_HOSTNAME=mail.auth.shahroozjb.ir \
  TLS_EMAIL=admin@example.com \
  bash deploy/mail-vps/bootstrap_mail_host.sh
```

اسکریپت:

1. Postfix و OpenDKIM را نصب و persistent می‌کند؛
2. Shim را روی loopback اجرا می‌کند؛
3. nginx را روی HTTPS قرار می‌دهد؛
4. گواهی Let's Encrypt را می‌گیرد؛
5. health check را بدون چاپ token اجرا می‌کند؛
6. مسیر HTTPS نهایی را `https://mail.auth.shahroozjb.ir/send` می‌سازد.

## اتصال Backend

پس از موفقیت bootstrap، در Secret/Environment امن Backend فقط این مقدار را تغییر دهید:

```dotenv
MAIL_HTTP_URL=https://mail.auth.shahroozjb.ir/send
MAIL_HTTP_TOKEN=<همان token مشترک، بدون ثبت در Git>
MAIL_TRANSPORT=http
MAIL_SENDER_DOMAIN=auth.shahroozjb.ir
MAIL_HTTP_FROM=JB Store <no-reply@auth.shahroozjb.ir>
```

سپس `python -m app.email_check` و یک تست کنترل‌شده به صندوق مجاز اجرا شود. نتیجهٔ پذیرش HTTP به‌تنهایی کافی نیست؛ باید دریافت Inbox و هدرهای SPF/DKIM/DMARC نیز بررسی شوند.
