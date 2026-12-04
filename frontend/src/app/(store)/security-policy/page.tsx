import Link from "next/link";
import { Icon } from "@/components/Icon";

export const metadata = {
  title: "سیاست افشای مسئولانهٔ آسیب‌پذیری",
  description: "اگر آسیب‌پذیری امنیتی در جی‌بی‌استور پیدا کرده‌اید، این‌جا نحوهٔ گزارش امن و تعهدات ما را می‌خوانید.",
  alternates: { canonical: "/security-policy" },
};

const RULES: [string, string][] = [
  ["گزارش خصوصی", "جزئیات را فقط از طریق تیکت پشتیبانی (موضوع «امنیت») یا نشانی‌های فایل security.txt بفرستید و تا رفع مشکل منتشر نکنید."],
  ["بدون آسیب", "به داده یا حساب دیگران دسترسی نگیرید، آن را تغییر ندهید و فقط حداقلِ لازم برای اثبات مشکل را انجام دهید."],
  ["ممنوع‌ها", "حملهٔ انکار سرویس، مهندسی اجتماعی، اسپم پیامک/OTP، پرداخت واقعی با کارت دیگران و اسکن انبوه خودکار مجاز نیست."],
  ["جزئیات کافی", "نشانی، گام‌های بازتولید، درخواست/پاسخ نمونه و اثر احتمالی را بنویسید تا سریع‌تر بررسی شود."],
];

const PROMISES: [string, string][] = [
  ["تأیید دریافت", "حداکثر ظرف ۳ روز کاری پاسخ می‌دهیم."],
  ["رفع و اطلاع‌رسانی", "پس از تأیید، موارد بحرانی در اولین فرصت رفع و نتیجه به شما اعلام می‌شود."],
  ["بندر امن", "پژوهشی که با این قواعد و با حسن نیت انجام شود را پیگرد نمی‌کنیم."],
];

export default function SecurityPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl px-3 py-8 md:px-4 md:py-10">
      <h1 className="mb-3 text-3xl font-black">سیاست افشای مسئولانهٔ آسیب‌پذیری</h1>
      <p className="mb-8 leading-8 text-ink-500">امنیت سفارش‌ها، کیف پول و اطلاعات کاربران برای ما اولویت اول است. اگر ضعفی پیدا کرده‌اید، از همکاری‌تان سپاس‌گزاریم.</p>

      <section className="card mb-5 p-6">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-black"><Icon name="shield" className="h-5 w-5 text-brand-600" /> قواعد گزارش</h2>
        <ul className="space-y-3">
          {RULES.map(([t, d]) => <li key={t} className="leading-8"><b>{t}:</b> <span className="text-ink-600">{d}</span></li>)}
        </ul>
      </section>

      <section className="card mb-5 p-6">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-black"><Icon name="check" className="h-5 w-5 text-mint-600" /> تعهد ما</h2>
        <ul className="space-y-3">
          {PROMISES.map(([t, d]) => <li key={t} className="leading-8"><b>{t}:</b> <span className="text-ink-600">{d}</span></li>)}
        </ul>
      </section>

      <div className="flex flex-wrap gap-3">
        <Link href="/account/tickets/new" className="btn-primary"><Icon name="ticket" /> ثبت گزارش (تیکت)</Link>
        <a href="/.well-known/security.txt" className="btn-ghost" dir="ltr">security.txt</a>
      </div>
    </div>
  );
}
