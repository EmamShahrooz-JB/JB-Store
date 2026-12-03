import Link from "next/link";
import { HelpCta } from "@/components/content/HelpCta";
import { HelpSearch } from "@/components/content/HelpSearch";
import { Icon } from "@/components/Icon";
import { faqItems, HELP_PAGES, LEGAL_PAGES, type ContentPage } from "@/lib/pages";
import { serverGet } from "@/lib/server";

export const metadata = {
  title: "مرکز راهنما",
  description: "راهنمای خرید، تحویل، پرداخت، بازگشت وجه، ضمانت و پاسخ سؤالات متداول جی‌بی استور در یک‌جا.",
  alternates: { canonical: "/help" },
};
export const revalidate = 120;

const QUICK: { href: string; icon: string; label: string; desc: string }[] = [
  { href: "/track", icon: "truck", label: "پیگیری سفارش", desc: "با شماره سفارش و موبایل" },
  { href: "/account/orders", icon: "box", label: "سفارش‌های من", desc: "وضعیت و اطلاعات تحویل" },
  { href: "/support/chat", icon: "chat", label: "پشتیبانی آنلاین", desc: "پاسخ فوری به سؤال‌ها" },
  { href: "/account/tickets", icon: "ticket", label: "تیکت‌های من", desc: "پیگیری درخواست‌ها" },
  { href: "/feedback", icon: "thumb", label: "شکایات و پیشنهادات", desc: "صدای شما را می‌شنویم" },
  { href: "/feedback?type=bug", icon: "alert", label: "گزارش مشکل", desc: "خطا یا اشکال سایت" },
];

export default async function HelpPage() {
  const pages = (await serverGet<ContentPage[]>("/pages", 120))?.data || [];
  const faq = faqItems(pages.find((p) => p.key === "faq")?.body || "").slice(0, 5);
  return (
    <div className="pb-10">
      {/* no overflow-hidden on the section itself: the search results dropdown must overlap the cards below */}
      <section className="on-dark relative bg-gradient-to-br from-royal-700 via-brand-solid to-bubble-500 px-4 pb-20 pt-12 text-center text-white md:pb-24 md:pt-16">
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <div className="absolute -right-20 -top-24 h-72 w-72 rounded-full bg-white/10 blur-2xl" />
          <div className="absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-sun-400/25 blur-3xl" />
        </div>
        <nav className="relative mb-4 text-sm text-white/70" aria-label="مسیر"><Link href="/" className="hover:text-white">خانه</Link> / <span className="font-semibold text-white">مرکز راهنما</span></nav>
        <h1 className="relative text-3xl font-black md:text-4xl">چطور می‌توانیم کمکتان کنیم؟</h1>
        <p className="relative mx-auto mb-8 mt-3 max-w-xl text-white/80">پاسخ بیشتر سؤال‌ها همین‌جاست؛ جستجو کنید یا یک موضوع را انتخاب کنید.</p>
        <div className="relative z-30"><HelpSearch pages={pages} /></div>
      </section>

      <div className="mx-auto -mt-12 max-w-6xl px-3 md:px-4">
        <div className="relative grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {QUICK.map((x) => (
            <Link key={x.href} href={x.href} className="card group flex flex-col items-center gap-2 p-4 text-center transition hover:-translate-y-1 hover:shadow-[var(--shadow-soft)]">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-50 text-brand-600 transition group-hover:bg-brand-solid group-hover:text-white"><Icon name={x.icon} className="h-5 w-5" /></span>
              <span className="text-sm font-black text-ink-900">{x.label}</span>
              <span className="text-[11px] leading-5 text-ink-400">{x.desc}</span>
            </Link>
          ))}
        </div>

        <h2 className="mb-4 mt-12 text-xl font-black">موضوعات راهنما</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {HELP_PAGES.map((x) => (
            <Link key={x.key} href={`/${x.key}`} className="card group flex items-start gap-4 p-5 transition hover:-translate-y-1 hover:shadow-[var(--shadow-soft)]">
              <span className="clay-icon h-12 w-12 shrink-0 bg-gradient-to-br from-brand-50 to-brand-100 text-brand-600"><Icon name={x.icon} className="h-6 w-6" /></span>
              <span className="min-w-0">
                <span className="block font-black text-ink-900 transition group-hover:text-brand-700">{x.label}</span>
                <span className="mt-1 block text-sm leading-6 text-ink-500">{x.desc}</span>
              </span>
            </Link>
          ))}
        </div>

        {faq.length > 0 && (
          <section className="mt-12 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="card p-5 md:p-7">
              <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-black">پرتکرارترین سؤال‌ها</h2><Link href="/faq" className="text-sm font-bold text-brand-700">همهٔ سؤالات</Link></div>
              <div className="space-y-2.5">
                {faq.map((f) => (
                  <details key={f.q} className="clay-in group px-5 py-3.5 open:bg-surface">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-extrabold text-ink-900">{f.q}<span className="text-xl text-brand-600 transition group-open:rotate-45" aria-hidden="true">+</span></summary>
                    <p className="mt-2 text-sm leading-7 text-ink-600">{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
            <div className="card p-5 md:p-7">
              <h2 className="mb-3 text-lg font-black">قوانین و سیاست‌ها</h2>
              <ul className="space-y-1">
                {LEGAL_PAGES.map((x) => (
                  <li key={x.key}><Link href={`/${x.key}`} className="flex items-center gap-2.5 rounded-xl px-2 py-2 text-sm text-ink-600 transition hover:bg-brand-50 hover:text-brand-700"><Icon name={x.icon} className="h-4 w-4" />{x.label}</Link></li>
                ))}
              </ul>
            </div>
          </section>
        )}
        <HelpCta />
      </div>
    </div>
  );
}
