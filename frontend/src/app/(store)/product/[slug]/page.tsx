import Link from "next/link";
import { notFound } from "next/navigation";
import { AddToCart } from "@/components/AddToCart";
import { Icon } from "@/components/Icon";
import { JsonLd } from "@/components/JsonLd";
import { Reveal } from "@/components/motion";
import { ProductActions } from "@/components/ProductActions";
import { ProductGallery } from "@/components/ProductGallery";
import { ProductGrid } from "@/components/ProductCard";
import { ProductTabs } from "@/components/ProductTabs";
import { RecentlyViewedStrip } from "@/components/RecentlyViewed";
import { Stars } from "@/components/Stars";
import { SectionTitle } from "@/components/ui";
import { faDigits } from "@/lib/format";
import { serverGet } from "@/lib/server";
import { abs } from "@/lib/site";
import type { ProductCard, ProductDetail, RatingSummary } from "@/lib/types";

type Props = { params: Promise<{ slug: string }> };
type Detail = ProductDetail & { related: ProductCard[]; similar: ProductCard[]; rating_distribution: RatingSummary["distribution"] };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const r = await serverGet<Detail>(`/products/${encodeURIComponent(slug)}`, 15);
  if (!r) return { title: "محصول یافت نشد" };
  const p = r.data;
  return {
    title: p.title,
    description: p.short_description || undefined,
    alternates: { canonical: `/product/${p.slug}` },
    openGraph: { title: p.title, description: p.short_description || undefined, images: p.image_url ? [p.image_url] : undefined, type: "website" },
  };
}

function productLd(p: Detail) {
  const url = abs(`/product/${p.slug}`);
  const images = (p.images.length ? p.images.map((i) => i.url) : [p.image_url]).filter(Boolean).map((u) => abs(u as string));
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org", "@type": "Product", name: p.title, description: p.short_description || p.description?.slice(0, 300) || undefined,
    sku: String(p.id), url, image: images.length ? images : undefined, category: p.category?.name,
    brand: { "@type": "Brand", name: p.brand?.name || "JB Store" },
  };
  if (p.price) {
    ld.offers = {
      "@type": "Offer", url, priceCurrency: "IRR", price: String(Number(p.price) * 10), // Schema.org needs ISO-4217; 1 Toman = 10 IRR
      availability: p.available ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition", seller: { "@type": "Organization", name: "JB Store" },
    };
  }
  if (p.rating && p.review_count) ld.aggregateRating = { "@type": "AggregateRating", ratingValue: p.rating, reviewCount: p.review_count, bestRating: 5, worstRating: 1 };
  const crumbs = [{ name: "خانه", item: abs("/") }, ...(p.category ? [{ name: p.category.name, item: abs(`/category/${p.category.slug}`) }] : []), { name: p.title, item: url }];
  return [ld, { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, ...c })) }];
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const r = await serverGet<Detail>(`/products/${encodeURIComponent(slug)}`, 15);
  if (!r) notFound();
  // Defensive defaults: ISR may briefly serve a payload cached before a field was added.
  const p: Detail = { ...r.data, related: r.data.related || [], similar: r.data.similar || [], specs: r.data.specs || [], images: r.data.images || [] };
  const gallery = p.images.length ? p.images : [{ url: p.image_url, alt: p.title }];
  const summary: RatingSummary = { average: p.rating ?? null, count: p.review_count ?? 0, distribution: p.rating_distribution || { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 } };
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <JsonLd data={productLd(p)} />
      <nav className="mb-5 flex flex-wrap items-center gap-1.5 text-sm text-ink-400" aria-label="مسیر">
        <Link href="/" className="hover:text-brand-600">خانه</Link> <span>/</span>
        {p.category && <><Link href={`/category/${p.category.slug}`} className="hover:text-brand-600">{p.category.name}</Link> <span>/</span></>}
        <span className="font-semibold text-ink-600">{p.title}</span>
      </nav>
      <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr]">
        <ProductGallery images={gallery} title={p.title} discount={p.discount_percent} />
        <Reveal from="left">
          <div>
            <div className="flex flex-wrap gap-2">
              {p.category && <Link href={`/category/${p.category.slug}`} className="chip bg-brand-50 text-brand-700 transition hover:scale-105">{p.category.name}</Link>}
              {p.brand && <Link href={`/brand/${encodeURIComponent(p.brand.slug)}`} className="chip bg-surface text-ink-600 shadow-[var(--shadow-soft)] transition hover:scale-105 hover:text-brand-700"><Icon name="badge" className="h-3.5 w-3.5" /> برند: {p.brand.name}</Link>}
            </div>
            <h1 className="mt-3 text-2xl font-black leading-[1.7] md:text-3xl">{p.title}</h1>
            <a href="#reviews" className="mt-2 inline-flex items-center gap-2 text-sm text-ink-500 transition hover:text-brand-600">
              {p.rating && p.review_count ? (
                <><Stars value={Number(p.rating)} /> <b className="text-ink-800">{faDigits(p.rating)}</b> <span>({faDigits(p.review_count)} نظر)</span></>
              ) : (
                <><Icon name="star" className="h-4 w-4" /> اولین نظر را ثبت کنید</>
              )}
            </a>
            {p.short_description && <p className="mt-3 leading-8 text-ink-500">{p.short_description}</p>}
            <div className="mt-5 flex flex-wrap gap-2 text-xs">
              {p.delivery_time && <span className="chip bg-surface text-ink-600"><Icon name="clock" className="h-3.5 w-3.5 text-brand-500" /> تحویل: {p.delivery_time}</span>}
              {p.stock !== null && p.stock > 0 && <span className="chip bg-sun-100 text-sun-700">فقط {faDigits(p.stock)} عدد باقی مانده</span>}
              {!p.available && <span className="chip bg-ink-100 text-ink-600">فعلاً ناموجود</span>}
              <span className="chip bg-surface text-ink-600"><Icon name="shield" className="h-3.5 w-3.5 text-mint-600" /> بازگشت وجه در صورت عدم تحویل</span>
            </div>
            <AddToCart product={p} />
            <ProductActions id={p.id} slug={p.slug} title={p.title} available={p.available} />
            <div className="mt-6 grid grid-cols-3 gap-2 text-center text-[11px] font-bold text-ink-600 sm:text-xs">
              {[["bolt", "تحویل آنی/سریع"], ["lock", "پرداخت امن و شفاف"], ["chat", "پشتیبانی واقعی"]].map(([i, l]) => (
                <div key={l} className="card flex flex-col items-center gap-1.5 px-2 py-3"><Icon name={i} className="h-5 w-5 text-brand-500" />{l}</div>
              ))}
            </div>
          </div>
        </Reveal>
      </div>
      <ProductTabs slug={p.slug} description={p.description} specs={p.specs} summary={summary} />
      {p.related.length > 0 && (
        <section className="mt-16"><Reveal><SectionTitle title="محصولات مرتبط" href={p.category ? `/category/${p.category.slug}` : undefined} /></Reveal><ProductGrid items={p.related.slice(0, 4)} /></section>
      )}
      {p.similar.length > 0 && (
        <section className="mt-16"><Reveal><SectionTitle title="محصولات مشابه" subtitle="از دسته‌های دیگر" /></Reveal><ProductGrid items={p.similar.slice(0, 4)} /></section>
      )}
      <RecentlyViewedStrip excludeId={p.id} />
    </div>
  );
}
