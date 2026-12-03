import Link from "next/link";
import { TrustBadges } from "@/components/content/TrustBadges";
import { Icon } from "@/components/Icon";
import { faDigits } from "@/lib/format";
import type { Trust } from "@/lib/pages";
import { serverGet } from "@/lib/server";

export const metadata = {
  title: "چرا JB Store؟ مزایای خرید از جی‌بی استور",
  description: "تحویل فوری و خودکار، قیمت شفاف به تومان، پرداخت امن، ضمانت بازگشت وجه و پشتیبانی در وب، تلگرام و بله.",
  alternates: { canonical: "/why-jb" },
};
export const revalidate = 300;

type Stats = { products: number; categories: number; completed_orders: number; customers: number; reviews: number; average_rating: string | null };

const BENEFITS = [
  { icon: "bolt", title: "تحویل فوری و خودکار", text: "بیشتر سفارش‌ها چند ثانیه پس از پرداخت، بدون انتظار و به‌صورت خودکار تحویل می‌شوند." },
  { icon: "coin", title: "قیمت شفاف به تومان", text: "قیمت نهایی پیش از پرداخت مشخص و در لحظهٔ ثبت سفارش ثابت می‌شود؛ بدون هزینهٔ پنهان." },
  { icon: "shield", title: "ضمانت بازگشت وجه", text: "اگر سفارشی تحویل نشود، مبلغ کامل آن فوراً به کیف پول شما برمی‌گردد." },
  { icon: "lock", title: "پرداخت و حساب امن", text: "درگاه رسمی بانکی، ورود با کد یک‌بارمصرف و رمزنگاری اطلاعات تحویل." },
  { icon: "telegram", title: "خرید از وب، تلگرام و بله", text: "یک حساب، همهٔ کانال‌ها؛ سفارش، کیف پول و تیکت‌ها همه‌جا یکسان است." },
  { icon: "gift", title: "باشگاه مشتریان", text: "با هر خرید امتیاز بگیرید، سطح‌تان را ارتقا دهید و امتیاز را به تخفیف تبدیل کنید." },
];
const STEPS = [
  { icon: "search", title: "انتخاب", text: "محصول را پیدا کنید و قیمت نهایی را ببینید." },
  { icon: "user", title: "ورود سریع", text: "فقط با شمارهٔ موبایل و کد تأیید." },
  { icon: "wallet", title: "پرداخت امن", text: "درگاه بانکی یا کیف پول." },
  { icon: "check", title: "تحویل", text: "در حساب کاربری و ربات‌ها." },
];

export default async function WhyJbPage() {
  const [stats, trust] = await Promise.all([
    serverGet<Stats>("/stats/public", 300),
    serverGet<{ trust?: Trust }>("/pages/trust", 300),
  ]);
  const s = stats?.data;
  // Only show real numbers that are meaningful (avoid advertising tiny counts on a young store).
  const items = s ? [
    s.completed_orders >= 20 && { v: faDigits(s.completed_orders.toLocaleString("en")), l: "سفارش تحویل‌شده" },
    s.customers >= 20 && { v: faDigits(s.customers.toLocaleString("en")), l: "مشتری راضی" },
    s.products >= 5 && { v: faDigits(s.products), l: "محصول فعال" },
    s.categories >= 3 && { v: faDigits(s.categories), l: "دسته‌بندی" },
    s.average_rating && s.reviews >= 5 && { v: `${faDigits(s.average_rating)} از ۵`, l: `میانگین امتیاز (${faDigits(s.reviews)} نظر)` },
  ].filter(Boolean) as { v: string; l: string }[] : [];

  return (
    <div className="pb-12">
      <section className="on-dark relative overflow-hidden bg-gradient-to-br from-night-900 via-royal-800 to-brand-solid px-4 py-16 text-center text-white md:py-24">
        <div className="absolute -left-24 top-10 h-80 w-80 rounded-full bg-bubble-500/30 blur-3xl" aria-hidden="true" />
        <div className="absolute -right-16 bottom-0 h-72 w-72 rounded-full bg-sun-400/20 blur-3xl" aria-hidden="true" />
        <nav className="relative mb-5 text-sm text-white/60" aria-label="مسیر"><Link href="/" className="hover:text-white">خانه</Link> / <span className="text-white">چرا JB Store</span></nav>
        <h1 className="relative mx-auto max-w-3xl text-3xl font-black leading-[3rem] md:text-5xl md:leading-[4.25rem]">خرید دیجیتال، <span className="text-sun-400">سریع</span>، <span className="text-bubble-500">شفاف</span> و مطمئن</h1>
        <p className="relative mx-auto mt-5 max-w-2xl leading-8 text-white/80">JB Store برای این ساخته شده که خرید گیفت‌کارت، اشتراک و خدمات ارزی برای شما به اندازهٔ یک پیام ساده باشد.</p>
        <div className="relative mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/products" className="btn-primary h-12 px-8">شروع خرید</Link>
          <Link href="/guide" className="rounded-2xl bg-white/10 px-6 py-3 text-sm font-bold backdrop-blur transition hover:bg-white/20">راهنمای خرید</Link>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-3 md:px-4">
        {items.length > 0 && (
          <section className="relative -mt-10 flex flex-wrap justify-center gap-3">
            {items.slice(0, 4).map((x) => (
              <div key={x.l} className="card w-[calc(50%-0.375rem)] p-5 text-center md:w-60">
                <p className="text-2xl font-black text-gradient md:text-3xl">{x.v}</p>
                <p className="mt-1 text-xs font-semibold text-ink-500">{x.l}</p>
              </div>
            ))}
          </section>
        )}

        <section className="mt-14">
          <h2 className="mb-2 text-center text-2xl font-black">چه چیزی JB Store را متفاوت می‌کند؟</h2>
          <p className="mb-8 text-center text-ink-500">شش دلیل که مشتریان ما دوباره برمی‌گردند</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {BENEFITS.map((b, i) => (
              <div key={b.title} className="card group p-6 transition hover:-translate-y-1 hover:shadow-[var(--shadow-soft)]" style={{ animationDelay: `${i * 60}ms` }}>
                <span className="on-dark clay-icon mb-4 h-14 w-14 bg-gradient-to-br from-brand-50 to-brand-100 text-brand-600 transition group-hover:from-brand-500 group-hover:to-royal-700 group-hover:text-white"><Icon name={b.icon} className="h-7 w-7" /></span>
                <h3 className="text-lg font-black">{b.title}</h3>
                <p className="mt-2 text-sm leading-7 text-ink-500">{b.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-14 rounded-[2rem] bg-surface p-6 shadow-[var(--shadow-soft)] md:p-10">
          <h2 className="mb-8 text-center text-2xl font-black">خرید در چهار قدم</h2>
          <ol className="grid gap-6 md:grid-cols-4">
            {STEPS.map((st, i) => (
              <li key={st.title} className="relative text-center">
                {i < STEPS.length - 1 && <span className="absolute left-0 top-7 hidden h-0.5 w-1/2 -translate-x-1/2 bg-gradient-to-l from-brand-200 to-transparent md:block" aria-hidden="true" />}
                <span className="relative mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-solid text-white shadow-lg"><Icon name={st.icon} className="h-6 w-6" />
                  <b className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-sun-400 text-xs text-night-900">{faDigits(i + 1)}</b></span>
                <h3 className="mt-4 font-black">{st.title}</h3>
                <p className="mt-1 text-sm text-ink-500">{st.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-14 grid items-center gap-6 md:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <h2 className="text-xl font-black">اعتماد، اولویت ماست</h2>
            <p className="mt-2 leading-8 text-ink-500">قوانین تحویل، بازگشت وجه و ضمانت را شفاف نوشته‌ایم تا قبل از خرید بدانید چه انتظاری داشته باشید.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {[["/delivery", "تحویل"], ["/returns", "بازپرداخت"], ["/warranty", "ضمانت"], ["/trust", "نمادها"]].map(([h, l]) => <Link key={h} href={h} className="rounded-full bg-brand-50 px-4 py-2 text-sm font-bold text-brand-700 hover:bg-brand-100">{l}</Link>)}
            </div>
          </div>
          <TrustBadges trust={trust?.data.trust || {}} compact />
        </section>
      </div>
    </div>
  );
}
