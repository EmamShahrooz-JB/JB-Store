import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/Icon";
import { JsonLd } from "@/components/JsonLd";
import { ProductGrid } from "@/components/ProductCard";
import { Countdown, CouponCard } from "@/components/promo";
import { accentOf } from "@/lib/promo";
import { RichText } from "@/components/RichText";
import { EmptyState } from "@/components/ui";
import { faDate, faDigits } from "@/lib/format";
import { serverGet } from "@/lib/server";
import { abs } from "@/lib/site";
import type { Campaign, ProductCard, PublicCoupon } from "@/lib/types";

type Detail = Campaign & { description: string | null; products: ProductCard[]; coupon: PublicCoupon | null };
type Props = { params: Promise<{ slug: string }> };

const load = async (slug: string) => (await serverGet<Detail>(`/campaigns/${encodeURIComponent(slug)}`, 30))?.data;

export async function generateMetadata({ params }: Props) {
  const c = await load((await params).slug);
  if (!c) return { title: "کمپین یافت نشد" };
  return { title: c.title, description: c.subtitle || `جشنوارهٔ ${c.title} در جی‌بی استور`, alternates: { canonical: `/campaigns/${c.slug}` },
    robots: c.state === "ended" ? { index: false, follow: true } : undefined };
}

export default async function CampaignPage({ params }: Props) {
  const c = await load((await params).slug);
  if (!c) notFound();
  const a = accentOf(c.accent);
  const products = c.products || [];
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      {c.state !== "ended" && (
        <JsonLd data={{ "@context": "https://schema.org", "@type": "SaleEvent", name: c.title, description: c.subtitle || undefined, url: abs(`/campaigns/${c.slug}`),
          startDate: c.starts_at || undefined, endDate: c.ends_at || undefined, eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
          location: { "@type": "VirtualLocation", url: abs(`/campaigns/${c.slug}`) }, organizer: { "@type": "Organization", name: "JB Store", url: abs("/") } }} />
      )}
      <nav className="mb-4 text-sm text-ink-400" aria-label="مسیر"><Link href="/" className="hover:text-brand-600">خانه</Link> / <Link href="/campaigns" className="hover:text-brand-600">جشنواره‌ها</Link> / <span className="font-semibold text-ink-600">{c.title}</span></nav>
      <section className={`relative isolate overflow-hidden rounded-[2rem] bg-gradient-to-br p-6 text-white shadow-[var(--shadow-soft)] md:p-10 ${a.bg}`}>
        {c.banner_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.banner_url} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-30 mix-blend-overlay" />
        )}
        <span aria-hidden="true" className="pointer-events-none absolute -left-16 -top-16 -z-10 h-64 w-64 rounded-full bg-white/10" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-20 right-1/3 -z-10 h-56 w-56 rounded-full bg-white/10" />
        <span className="inline-flex items-center gap-2 rounded-full bg-white/20 px-3 py-1 text-xs font-bold backdrop-blur-sm">
          {c.state === "live" ? <><span className="h-2 w-2 animate-pulse rounded-full bg-surface" /> در جریان</> : c.state === "upcoming" ? "به‌زودی" : "این جشنواره به پایان رسیده است"}
        </span>
        <h1 className="mt-3 text-3xl font-black leading-[1.6] md:text-4xl">{c.title}</h1>
        {c.subtitle && <p className="mt-2 max-w-2xl text-base leading-8 opacity-90 md:text-lg">{c.subtitle}</p>}
        <div className="mt-6 flex flex-wrap items-center gap-4">
          {c.state === "live" && c.ends_at && <div><div className="mb-1.5 text-xs opacity-85">تا پایان جشنواره</div><Countdown to={c.ends_at} /></div>}
          {c.state === "upcoming" && c.starts_at && <div><div className="mb-1.5 text-xs opacity-85">تا شروع جشنواره ({faDate(c.starts_at)})</div><Countdown to={c.starts_at} /></div>}
          {c.state === "ended" && c.ends_at && <p className="text-sm opacity-90">پایان: {faDate(c.ends_at)}</p>}
          <span className="chip bg-white/20 text-white backdrop-blur-sm"><Icon name="box" className="h-3.5 w-3.5" /> {faDigits(products.length)} محصول</span>
        </div>
      </section>

      {c.coupon && c.state === "live" && (
        <section className="mx-auto mt-6 max-w-2xl">
          <h2 className="mb-3 flex items-center gap-2 font-black"><Icon name="tag" className="h-5 w-5 text-sun-600" /> کد تخفیف این جشنواره</h2>
          <CouponCard c={c.coupon} />
        </section>
      )}

      {c.description && <div className="card mt-6 p-5 md:p-7"><RichText body={c.description} /></div>}

      <section className="mt-8">
        <h2 className="mb-4 text-xl font-black">محصولات جشنواره</h2>
        {c.state === "ended" ? (
          <EmptyState icon="clock" title="جشنواره به پایان رسیده است" text="محصولات همچنان با قیمت روز در فروشگاه موجودند." action={<Link href="/campaigns" className="btn-primary">جشنواره‌های فعال</Link>} />
        ) : products.length ? <ProductGrid items={products} /> : (
          <EmptyState icon="box" title="محصول فعالی در این جشنواره نیست" text="ممکن است موجودی محصولات تمام شده باشد." action={<Link href="/products" className="btn-primary">همهٔ محصولات</Link>} />
        )}
      </section>
    </div>
  );
}
