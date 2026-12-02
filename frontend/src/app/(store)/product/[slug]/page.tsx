import Link from "next/link";
import { notFound } from "next/navigation";
import { AddToCart } from "@/components/AddToCart";
import { Icon } from "@/components/Icon";
import { Reveal } from "@/components/motion";
import { ProductGallery } from "@/components/ProductGallery";
import { ProductGrid } from "@/components/ProductCard";
import { SectionTitle } from "@/components/ui";
import { faDigits } from "@/lib/format";
import { serverGet } from "@/lib/server";
import type { ProductCard, ProductDetail } from "@/lib/types";

type Props = { params: Promise<{ slug: string }> };
type Detail = ProductDetail & { related: ProductCard[] };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const r = await serverGet<Detail>(`/products/${encodeURIComponent(slug)}`, 15);
  return { title: r?.data.title || "محصول", description: r?.data.short_description || undefined };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const r = await serverGet<Detail>(`/products/${encodeURIComponent(slug)}`, 15);
  if (!r) notFound();
  const p = r.data;
  const gallery = p.images.length ? p.images : [{ url: p.image_url, alt: p.title }];
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <nav className="mb-5 flex flex-wrap items-center gap-1.5 text-sm text-ink-400" aria-label="مسیر">
        <Link href="/" className="hover:text-brand-600">خانه</Link> <span>/</span>
        {p.category && <><Link href={`/category/${p.category.slug}`} className="hover:text-brand-600">{p.category.name}</Link> <span>/</span></>}
        <span className="font-semibold text-ink-600">{p.title}</span>
      </nav>
      <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr]">
        <ProductGallery images={gallery} title={p.title} discount={p.discount_percent} />
        <Reveal from="left">
          <div>
            {p.category && <Link href={`/category/${p.category.slug}`} className="chip bg-brand-50 text-brand-700 transition hover:scale-105">{p.category.name}</Link>}
            <h1 className="mt-3 text-2xl font-black leading-[1.7] md:text-3xl">{p.title}</h1>
            {p.short_description && <p className="mt-3 leading-8 text-ink-500">{p.short_description}</p>}
            <div className="mt-5 flex flex-wrap gap-2 text-xs">
              {p.delivery_time && <span className="chip bg-white text-ink-600"><Icon name="clock" className="h-3.5 w-3.5 text-brand-500" /> تحویل: {p.delivery_time}</span>}
              {p.stock !== null && p.stock > 0 && <span className="chip bg-sun-100 text-sun-700">فقط {faDigits(p.stock)} عدد باقی مانده</span>}
              <span className="chip bg-white text-ink-600"><Icon name="shield" className="h-3.5 w-3.5 text-mint-600" /> بازگشت وجه در صورت عدم تحویل</span>
            </div>
            <AddToCart product={p} />
            {p.specs.length > 0 && (
              <div className="card mt-6 overflow-hidden">
                <h2 className="flex items-center gap-2 border-b-2 border-dashed border-ink-100 px-5 py-4 text-sm font-black"><Icon name="list" className="h-4 w-4 text-brand-500" /> مشخصات</h2>
                <dl className="divide-y-2 divide-dashed divide-ink-100 text-sm">
                  {p.specs.map((s, i) => (
                    <div key={i} className="grid grid-cols-[8rem_1fr] gap-3 px-5 py-3.5"><dt className="text-ink-500">{s.label}</dt><dd className="font-bold">{s.value}</dd></div>
                  ))}
                </dl>
              </div>
            )}
          </div>
        </Reveal>
      </div>
      {p.description && (
        <Reveal className="mt-12">
          <section className="card p-6 md:p-9">
            <h2 className="mb-4 text-lg font-black">توضیحات محصول</h2>
            <div className="whitespace-pre-line leading-8 text-ink-700">{p.description}</div>
          </section>
        </Reveal>
      )}
      {p.related.length > 0 && (
        <section className="mt-16"><Reveal><SectionTitle title="محصولات مشابه" /></Reveal><ProductGrid items={p.related.slice(0, 4)} /></section>
      )}
    </div>
  );
}
