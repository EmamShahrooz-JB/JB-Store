import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { JsonLd } from "@/components/JsonLd";
import { PageLoader } from "@/components/ui";
import { faDigits } from "@/lib/format";
import { serverGet } from "@/lib/server";
import { abs } from "@/lib/site";
import type { Brand } from "@/lib/types";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const b = (await serverGet<Brand>(`/brands/${encodeURIComponent(slug)}`, 60))?.data;
  if (!b) return { title: "برند یافت نشد" };
  return { title: `محصولات ${b.name}${b.name_en ? ` (${b.name_en})` : ""}`, description: b.description || `خرید آنلاین محصولات ${b.name} با تحویل سریع و قیمت روز.`,
    alternates: { canonical: `/brand/${b.slug}` } };
}

export default async function BrandPage({ params }: Props) {
  const { slug } = await params;
  const b = (await serverGet<Brand>(`/brands/${encodeURIComponent(slug)}`, 60))?.data;
  if (!b) notFound();
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <JsonLd data={{ "@context": "https://schema.org", "@type": "Brand", name: b.name_en || b.name, alternateName: b.name, url: abs(`/brand/${b.slug}`), logo: b.logo_url || undefined }} />
      <nav className="mb-4 text-sm text-ink-400" aria-label="مسیر"><Link href="/" className="hover:text-brand-600">خانه</Link> / <Link href="/brands" className="hover:text-brand-600">برندها</Link> / <span className="font-semibold text-ink-600">{b.name}</span></nav>
      <div className="card relative mb-8 flex items-center gap-4 overflow-hidden p-5 md:gap-6 md:p-8">
        <span className="clay-icon relative z-10 grid h-16 w-16 shrink-0 place-items-center overflow-hidden bg-gradient-to-br from-surface to-brand-50 text-2xl font-black text-brand-700 md:h-20 md:w-20">
          {b.logo_url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={b.logo_url} alt={`لوگوی ${b.name}`} className="h-full w-full object-contain p-2.5" />
            : (b.name_en || b.name).charAt(0).toUpperCase()}
        </span>
        <div className="relative z-10 min-w-0">
          <h1 className="text-2xl font-black md:text-3xl">{b.name} {b.name_en && <span className="ltr text-base font-bold text-ink-400">{b.name_en}</span>}</h1>
          {b.description ? <p className="mt-2 max-w-2xl leading-8 text-ink-500">{b.description}</p> : <p className="mt-2 text-sm text-ink-500">{faDigits(b.product_count || 0)} محصول فعال</p>}
        </div>
        <span aria-hidden="true" className="pointer-events-none absolute -left-10 -top-10 h-40 w-40 rounded-full bg-brand-100/70" />
      </div>
      <Suspense fallback={<PageLoader />}>
        <CatalogBrowser locked={{ brand: b.slug }} emptyAction={<Link href="/brands" className="btn-primary">برندهای دیگر</Link>} />
      </Suspense>
    </div>
  );
}
