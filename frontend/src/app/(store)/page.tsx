import Link from "next/link";
import { ForYou } from "@/components/ForYou";
import { HomeCta } from "@/components/HomeCta";
import { Icon } from "@/components/Icon";
import { CountUp, Parallax, Reveal, Tilt } from "@/components/motion";
import { Spotlight } from "@/components/MotionLayer";
import { ProductGrid } from "@/components/ProductCard";
import { CampaignCard } from "@/components/promo";
import { CatIcon, SectionTitle } from "@/components/ui";
import { serverGet } from "@/lib/server";
import type { Campaign, Category, ProductCard } from "@/lib/types";

type Home = {
  banners: { title: string; subtitle?: string; link?: string; image_url?: string }[];
  categories: Category[]; featured: ProductCard[]; bestsellers: ProductCard[]; newest: ProductCard[]; offers: ProductCard[];
};

const CAT_TINTS = [
  "from-brand-50 to-brand-100 text-brand-700", "from-sun-100 to-sun-200 text-sun-700", "from-sky-50 to-sky-100 text-sky-700",
  "from-bubble-100 to-bubble-200 text-danger-600", "from-mint-100 to-mint-200 text-mint-600", "from-violet-50 to-violet-100 text-violet-700",
];

function Orb({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return <span aria-hidden="true" className={`absolute rounded-full shadow-[inset_0_8px_14px_rgb(255_255_255/0.6),inset_0_-10px_18px_rgb(44_26_122/0.28),0_24px_30px_-14px_rgb(44_26_122/0.45)] ${className}`} style={style} />;
}

function Hero({ banner }: { banner?: Home["banners"][number] }) {
  const cards: [string, string, string, string, string][] = [
    ["rotate-[-9deg] translate-x-14 -translate-y-6", "from-[#8d70ff] to-[#5130d4]", "گیفت‌کارت", "gift", "animate-float"],
    ["rotate-[6deg] -translate-x-10 translate-y-10", "from-[#ffc65c] to-[#ff8a3d]", "اشتراک", "layers", "animate-float-rev"],
    ["rotate-[-3deg] translate-x-2 translate-y-[6.5rem]", "from-[#ff8fc3] to-[#e0305b]", "هوش مصنوعی", "sparkle", "animate-float-slow"],
  ];
  return (
    <section className="on-dark relative mt-5 overflow-hidden rounded-[2.75rem] bg-gradient-to-br from-brand-500 via-brand-solid to-royal-800 text-white shadow-[0_50px_80px_-40px_rgb(81_48_212/0.85),inset_0_6px_12px_rgb(255_255_255/0.35),inset_0_-12px_24px_rgb(44_26_122/0.5)]">
      <Spotlight />
      <Parallax speed={-0.06} className="pointer-events-none absolute inset-0">
        <Orb className="-left-14 -top-8 h-28 w-28 md:-left-10 md:top-10 md:h-40 md:w-40 animate-float-slow bg-gradient-to-br from-[#ff9ccb] to-[#e0305b] opacity-90" />
        <Orb className="bottom-4 left-4 h-10 w-10 md:bottom-10 md:left-1/3 md:h-16 md:w-16 animate-float-rev bg-gradient-to-br from-[#ffd36b] to-[#ff9a3d]" />
        <Orb className="right-1/3 top-3 h-7 w-7 md:top-6 md:h-10 md:w-10 animate-float bg-gradient-to-br from-[#9be8ff] to-[#2f7bff]" />
        <span className="absolute -bottom-24 right-10 h-72 w-72 rounded-full bg-white/10" />
      </Parallax>
      <div className="relative grid items-center gap-10 p-7 md:p-12 lg:grid-cols-[1.15fr_1fr] lg:p-14">
        <div className="animate-rise">
          <span className="chip bg-white/20 py-1.5 text-white ring-1 ring-white/30 backdrop-blur"><Icon name="bolt" className="h-3.5 w-3.5 text-sun-400" /> تحویل خودکار و سریع</span>
          <h1 className="mt-6 text-[2rem] font-black leading-[1.5] drop-shadow-[0_6px_10px_rgb(44_26_122/0.35)] md:text-[3.3rem] md:leading-[1.4]">
            {banner?.title || <>هرچه دیجیتال لازم داری،<br /><span className="text-shimmer bg-gradient-to-l from-sun-400 to-[#ffd9f0]">با تومان</span> بخر.</>}
          </h1>
          <p className="mt-5 max-w-lg text-base leading-8 text-brand-100">
            {banner?.subtitle || "گیفت‌کارت، اشتراک و خدمات ارزی با قیمت شفاف و نهایی؛ پرداخت با درگاه بانکی یا کیف پول، پیگیری در وب، تلگرام و بله."}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href={banner?.link || "/products"} className="btn h-13 bg-gradient-to-b from-surface to-brand-50 px-7 text-base text-brand-700 shadow-[0_16px_24px_-10px_rgb(28_22_66/0.6),inset_0_2px_3px_#fff,inset_0_-5px_8px_rgb(124_92_255/0.25)] hover:-translate-y-1">
              مشاهده محصولات <Icon name="chevron" className="h-4 w-4" />
            </Link>
            <Link href="/track" className="btn h-13 bg-white/15 px-7 text-base text-white ring-1 ring-white/35 backdrop-blur hover:-translate-y-1 hover:bg-white/25">پیگیری سفارش</Link>
          </div>
          <div className="mt-9 flex flex-wrap gap-x-6 gap-y-2 text-sm text-brand-100">
            {["بدون رمز عبور", "بازگشت وجه", "پشتیبانی ۲۴ ساعته"].map((t) => <span key={t} className="inline-flex items-center gap-1.5"><Icon name="check" className="h-4 w-4 text-mint-500" />{t}</span>)}
          </div>
        </div>
        <div className="hidden items-center justify-center lg:flex">
          <Tilt max={10} className="relative h-80 w-full max-w-sm">
            {cards.map(([pos, grad, label, emoji, anim], i) => (
              <div key={i} className={`absolute inset-x-0 top-6 mx-auto h-44 w-72 ${pos}`} style={{ zIndex: i + 1 }}>
                <div className={`${anim} h-full w-full rounded-[2rem] bg-gradient-to-br ${grad} p-5 shadow-[0_34px_40px_-20px_rgb(28_22_66/0.65),inset_0_5px_8px_rgb(255_255_255/0.55),inset_0_-8px_14px_rgb(0_0_0/0.22)]`}>
                  <div className="flex items-center justify-between text-sm font-black"><span>{label}</span><Icon name={emoji} className="h-7 w-7 drop-shadow" /></div>
                  <div className="mt-12 border-t-2 border-dashed border-white/50" />
                  <div className="mt-3 flex justify-between text-xs font-semibold opacity-90"><span>کد تحویل</span><span className="ltr tracking-widest">•••• •••• 24</span></div>
                </div>
              </div>
            ))}
          </Tilt>
        </div>
      </div>
    </section>
  );
}

export default async function HomePage() {
  const [res, camps] = await Promise.all([serverGet<Home>("/home", 30), serverGet<Campaign[]>("/campaigns?home=true", 60)]);
  const campaigns = (camps?.data || []).slice(0, 3);
  const h = res?.data;
  const banner = h?.banners?.[0];
  const empty = h && !h.featured.length && !h.bestsellers.length && !h.newest.length;
  const marquee = h ? Array.from(new Set([...h.categories.map((c) => c.name), ...[...h.featured, ...h.bestsellers, ...h.newest].map((p) => p.title)])).slice(0, 16) : [];

  return (
    <div className="mx-auto max-w-7xl px-3 md:px-4">
      <Hero banner={banner} />

      {/* Trust strip */}
      <section className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
        {[["shield", "پرداخت امن", "تأیید سمت سرور هر تراکنش", "from-brand-50 to-brand-100 text-brand-600"], ["bolt", "تحویل سریع", "بیشتر سفارش‌ها خودکار", "from-sun-100 to-sun-200 text-sun-700"],
          ["wallet", "بازگشت وجه", "در صورت عدم تحویل به کیف پول", "from-mint-100 to-mint-200 text-mint-600"], ["chat", "پشتیبانی واقعی", "تیکت در وب، تلگرام و بله", "from-bubble-100 to-bubble-200 text-danger-600"]].map(([icon, t, s, tint], i) => (
          <Reveal key={t} delay={i * 90} className="h-full">
            <div className="card card-hover flex h-full flex-col items-start gap-3 p-4 md:p-5 lg:flex-row lg:items-center lg:gap-4">
              <span className={`clay-icon h-12 w-12 bg-gradient-to-br ${tint}`}><Icon name={icon} className="h-6 w-6" /></span>
              <div><div className="text-sm font-black">{t}</div><div className="mt-0.5 text-xs leading-5 text-ink-500">{s}</div></div>
            </div>
          </Reveal>
        ))}
      </section>

      {/* Live catalogue marquee (category + product names from the backend) */}
      {marquee.length > 2 && (
        <Reveal className="mt-10">
          <div className="marquee clay-in overflow-hidden py-4" aria-hidden="true">
            <div className="marquee-track">
              {[...marquee, ...marquee].map((m, i) => (
                <span key={i} className="mx-5 inline-flex items-center gap-2 whitespace-nowrap text-lg font-black text-ink-500 transition hover:text-brand-600">
                  <span className="h-2 w-2 rounded-full bg-brand-300" />{m}
                </span>
              ))}
            </div>
          </div>
        </Reveal>
      )}

      {!h && (
        <div className="card mt-10 p-8 text-center text-ink-500">اتصال به سرور برقرار نشد. لطفاً چند لحظه دیگر دوباره تلاش کنید.</div>
      )}

      {h && h.categories.length > 0 && (
        <section className="mt-16">
          <Reveal><SectionTitle title="دسته‌بندی‌ها" subtitle="آنچه می‌خواهید را سریع‌تر پیدا کنید" /></Reveal>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-5 lg:grid-cols-6">
            {h.categories.map((c, i) => (
              <Reveal key={c.id} delay={i * 70} from="zoom" className="h-full">
                <Link href={`/category/${c.slug}`} className="card card-hover group flex h-full flex-col items-center gap-3 p-5 text-center">
                  <span className={`clay-icon h-16 w-16 bg-gradient-to-br text-3xl font-black transition duration-500 group-hover:-rotate-6 group-hover:scale-110 ${CAT_TINTS[i % CAT_TINTS.length]}`}><CatIcon icon={c.icon} name={c.name} /></span>
                  <span className="text-sm font-black text-ink-800">{c.name}</span>
                </Link>
              </Reveal>
            ))}
          </div>
        </section>
      )}

      {campaigns.length > 0 && (
        <section className="mt-16">
          <Reveal><SectionTitle title="جشنواره‌های در جریان" subtitle="مجموعه‌های ویژه با زمان محدود" href="/campaigns" /></Reveal>
          <div className="flex flex-wrap justify-center gap-4 [&>*]:w-full sm:[&>*]:w-[calc(50%-0.5rem)] lg:[&>*]:w-[calc(33.333%-0.7rem)]">
            {campaigns.map((c) => <CampaignCard key={c.id} c={c} />)}
          </div>
        </section>
      )}
      {h && h.offers.length > 0 && (
        <Reveal className="mt-16">
          <section className="relative overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-[#ffe9f1] via-[#fff1dc] to-[#ffe3b8] p-5 dark:from-[#2a1430] dark:via-[#251a26] dark:to-[#2e2111] shadow-[var(--shadow-soft)] md:p-8">
            <Orb className="-right-6 -top-6 h-24 w-24 animate-float-slow bg-gradient-to-br from-[#ffd36b] to-[#ff9a3d] opacity-80" />
            <Orb className="-bottom-6 left-10 h-14 w-14 animate-float-rev bg-gradient-to-br from-[#ff9ccb] to-[#e0305b] opacity-80" />
            <div className="relative">
              <SectionTitle title="پیشنهادهای ویژه" subtitle="تخفیف‌های فعلی فروشگاه" href="/products?sort=discount" />
              <ProductGrid items={h.offers.slice(0, 4)} />
            </div>
          </section>
        </Reveal>
      )}
      <ForYou />
      {h && h.featured.length > 0 && (
        <section className="mt-16"><Reveal><SectionTitle title="منتخب جی‌بی استور" href="/products?featured=true" /></Reveal><ProductGrid items={h.featured.slice(0, 8)} /></section>
      )}
      {h && h.bestsellers.length > 0 && (
        <section className="mt-16"><Reveal><SectionTitle title="پرفروش‌ترین‌ها" href="/products?sort=bestselling" /></Reveal><ProductGrid items={h.bestsellers} /></section>
      )}
      {h && h.newest.length > 0 && (
        <section className="mt-16"><Reveal><SectionTitle title="تازه‌ها" href="/products?sort=newest" /></Reveal><ProductGrid items={h.newest} /></section>
      )}
      {empty && (
        <div className="card mt-14 p-10 text-center">
          <h2 className="text-lg font-black">به‌زودی محصولات اضافه می‌شوند</h2>
          <p className="mt-2 text-sm text-ink-500">هنوز محصولی در فروشگاه منتشر نشده است.</p>
        </div>
      )}

      {/* How it works */}
      <section className="mt-20">
        <Reveal><SectionTitle title="خرید در سه قدم" subtitle="ساده، شفاف و بدون پیچیدگی" /></Reveal>
        <div className="relative grid gap-5 md:grid-cols-3">
          <span className="absolute inset-x-[16%] top-14 hidden border-t-[3px] border-dashed border-brand-300 md:block" aria-hidden="true" />
          {[["۱", "انتخاب محصول", "محصول یا سرویس موردنظر را انتخاب و در صورت نیاز اطلاعات تحویل را وارد کنید.", "from-brand-400 to-brand-solid"],
            ["۲", "پرداخت امن", "با درگاه بانکی یا موجودی کیف پول پرداخت کنید؛ مبلغ نهایی از قبل مشخص است.", "from-bubble-500 to-danger-solid"],
            ["۳", "دریافت سفارش", "کد یا اطلاعات سفارش در حساب کاربری و ربات شما نمایش داده می‌شود.", "from-sun-400 to-[#ff8a3d]"]].map(([n, t, d, g], i) => (
            <Reveal key={n} delay={i * 130}>
              <div className="card card-hover relative h-full p-6 pt-8 text-center">
                <span className={`clay-icon relative mx-auto mb-5 h-16 w-16 bg-gradient-to-b text-2xl font-black text-white ${g}`}>{n}</span>
                <h3 className="text-base font-black">{t}</h3>
                <p className="mt-2 text-sm leading-7 text-ink-500">{d}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Stats + CTA */}
      <Reveal className="mt-20">
        <section className="on-dark relative overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-night-800 to-night-950 p-8 text-white shadow-[0_40px_60px_-30px_rgb(28_22_66/0.8),inset_0_4px_8px_rgb(255_255_255/0.12),inset_0_-8px_16px_rgb(0_0_0/0.35)] md:p-12">
          <Orb className="-left-8 -top-8 h-32 w-32 animate-float-slow bg-gradient-to-br from-brand-400 to-royal-700 opacity-70" />
          <div className="relative grid items-center gap-8 md:grid-cols-[1.1fr_1fr]">
            <div>
              <HomeCta />
            </div>
            <div className="grid grid-cols-3 gap-3 text-center">
              {([[24, "/۷", "پشتیبانی"], [3, " کانال", "وب، تلگرام، بله"], [100, "٪", "تأیید سمت سرور پرداخت"]] as const).map(([n, suffix, l]) => (
                <div key={l} className="rounded-3xl bg-white/10 p-4 shadow-[inset_0_2px_4px_rgb(255_255_255/0.2),inset_0_-4px_8px_rgb(0_0_0/0.2)]">
                  <div className="text-xl font-black text-sun-400 md:text-3xl"><CountUp to={n} />{suffix}</div>
                  <div className="mt-1 text-xs leading-5 text-ink-200">{l}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </Reveal>
    </div>
  );
}
