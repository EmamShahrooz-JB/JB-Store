import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Reveal } from "@/components/motion";
import { faDigits } from "@/lib/format";
import { serverGet } from "@/lib/server";

export const metadata = { title: "تماس با ما" };
type Contact = { key: string; contact: { phone?: string; email?: string; address?: string; hours?: string; telegram?: string; bale?: string } };

/** "@jbstore", "jbstore" or a full t.me / ble.ir link -> bare username (letters, digits, underscore only). */
const handle = (v?: string) => (v || "").trim().replace(/^https?:\/\/(t\.me|telegram\.me|ble\.ir)\//i, "").replace(/^@/, "").replace(/[^A-Za-z0-9_]/g, "");

type Row = { icon: string; label: string; value: string; href?: string; ltr?: boolean; external?: boolean };

export default async function ContactPage() {
  const r = await serverGet<Contact>("/pages/contact", 120);
  const c = r?.data.contact || {};
  const tg = handle(c.telegram), bale = handle(c.bale);
  const phoneDigits = (c.phone || "").replace(/[^\d+]/g, "");
  const rows: Row[] = [
    c.hours && { icon: "clock", label: "ساعات پاسخ‌گویی", value: c.hours },
    c.phone && { icon: "info", label: "تلفن", value: faDigits(c.phone), href: phoneDigits ? `tel:${phoneDigits}` : undefined, ltr: true },
    c.email && { icon: "send", label: "ایمیل", value: c.email, href: `mailto:${c.email.trim()}`, ltr: true },
    tg && { icon: "telegram", label: "تلگرام", value: `@${tg}`, href: `https://t.me/${tg}`, ltr: true, external: true },
    bale && { icon: "chat", label: "بله", value: `@${bale}`, href: `https://ble.ir/${bale}`, ltr: true, external: true },
    c.address && { icon: "home", label: "نشانی", value: c.address },
  ].filter(Boolean) as Row[];

  return (
    <div className="mx-auto max-w-4xl px-3 py-8 md:px-4 md:py-10">
      <h1 className="mb-8 text-3xl font-black">تماس با ما</h1>
      <div className="grid gap-5 md:grid-cols-[1.3fr_1fr]">
        <Reveal from="right">
          <div className="card relative h-full overflow-hidden p-6 md:p-8">
            <span className="clay-icon mb-4 h-14 w-14 animate-float bg-gradient-to-br from-brand-400 to-brand-solid text-white"><Icon name="ticket" className="h-6 w-6" /></span>
            <h2 className="text-lg font-black">سریع‌ترین راه: تیکت پشتیبانی</h2>
            <p className="mt-3 leading-8 text-ink-500">
              برای پیگیری سفارش، مشکل پرداخت یا هر سؤال دیگر، از بخش پشتیبانی تیکت ثبت کنید. پاسخ‌ها در حساب کاربری و ربات‌های تلگرام و بله به شما اطلاع داده می‌شوند.
            </p>
            <Link href="/account/tickets/new" className="btn-primary mt-6"><Icon name="ticket" /> ثبت تیکت جدید</Link>
          </div>
        </Reveal>
        <Reveal from="left">
          <div className="card flex h-full flex-col p-6">
            {rows.length ? (
              <ul className="space-y-5">
                {rows.map((row) => {
                  const value = <span className={row.ltr ? "ltr inline-block" : ""}>{row.value}</span>;
                  return (
                    <li key={row.label} className="flex gap-3">
                      <span className="clay-icon h-11 w-11 bg-brand-50 text-brand-600"><Icon name={row.icon} className="h-5 w-5" /></span>
                      <div className="min-w-0">
                        <div className="text-xs text-ink-400">{row.label}</div>
                        <div className="mt-0.5 break-words font-bold">
                          {row.href ? <a href={row.href} className="hover:text-brand-700" {...(row.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{value}</a> : value}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm leading-7 text-ink-500">اطلاعات تماس هنوز توسط مدیریت فروشگاه ثبت نشده است. لطفاً از طریق تیکت با ما در ارتباط باشید.</p>
            )}
            <div className="min-h-6 flex-1" />
            <div className="border-t-2 border-dashed border-ink-100 pt-5">
              <div className="mb-3 text-xs font-bold text-ink-400">شاید پاسخ شما این‌جا باشد</div>
              <div className="grid gap-2">
                <Link href="/track" className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-ink-700 transition hover:bg-brand-50 hover:text-brand-700">
                  <Icon name="truck" className="h-4 w-4 text-brand-600" /> پیگیری سفارش بدون ورود
                </Link>
                <Link href="/faq" className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-ink-700 transition hover:bg-brand-50 hover:text-brand-700">
                  <Icon name="info" className="h-4 w-4 text-brand-600" /> سؤالات متداول
                </Link>
                <Link href="/terms" className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-ink-700 transition hover:bg-brand-50 hover:text-brand-700">
                  <Icon name="file" className="h-4 w-4 text-brand-600" /> قوانین و شرایط بازگشت وجه
                </Link>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </div>
  );
}
