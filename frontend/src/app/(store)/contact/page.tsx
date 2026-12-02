import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Reveal } from "@/components/motion";
import { serverGet } from "@/lib/server";

export const metadata = { title: "تماس با ما" };
type Contact = { key: string; contact: { phone?: string; email?: string; address?: string; hours?: string; telegram?: string } };

export default async function ContactPage() {
  const r = await serverGet<Contact>("/pages/contact", 120);
  const c = r?.data.contact || {};
  const rows = [
    ["chat", "ساعات پاسخ‌گویی", c.hours], ["info", "تلفن", c.phone], ["send", "ایمیل", c.email], ["home", "نشانی", c.address],
  ].filter(([, , v]) => v) as [string, string, string][];
  return (
    <div className="mx-auto max-w-4xl px-3 py-8 md:px-4 md:py-10">
      <h1 className="mb-8 text-3xl font-black">تماس با ما</h1>
      <div className="grid gap-5 md:grid-cols-[1.3fr_1fr]">
        <Reveal from="right">
          <div className="card relative h-full overflow-hidden p-6 md:p-8">
            <span className="clay-icon mb-4 h-14 w-14 animate-float bg-gradient-to-br from-brand-400 to-brand-600 text-white"><Icon name="ticket" className="h-6 w-6" /></span>
            <h2 className="text-lg font-black">سریع‌ترین راه: تیکت پشتیبانی</h2>
            <p className="mt-3 leading-8 text-ink-500">
              برای پیگیری سفارش، مشکل پرداخت یا هر سؤال دیگر، از بخش پشتیبانی تیکت ثبت کنید. پاسخ‌ها در حساب کاربری و ربات‌های تلگرام و بله به شما اطلاع داده می‌شوند.
            </p>
            <Link href="/account/tickets/new" className="btn-primary mt-6"><Icon name="ticket" /> ثبت تیکت جدید</Link>
          </div>
        </Reveal>
        <Reveal from="left">
          <div className="card h-full p-6">
            {rows.length ? (
              <ul className="space-y-5">
                {rows.map(([icon, label, value]) => (
                  <li key={label} className="flex gap-3">
                    <span className="clay-icon h-11 w-11 bg-brand-50 text-brand-600"><Icon name={icon} /></span>
                    <div><div className="text-xs text-ink-400">{label}</div><div className="mt-0.5 font-bold">{value}</div></div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm leading-7 text-ink-500">اطلاعات تماس هنوز توسط مدیریت فروشگاه ثبت نشده است. لطفاً از طریق تیکت با ما در ارتباط باشید.</p>
            )}
          </div>
        </Reveal>
      </div>
    </div>
  );
}
