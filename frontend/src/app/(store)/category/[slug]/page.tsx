import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { CatIcon, PageLoader } from "@/components/ui";
import { serverGet } from "@/lib/server";
import type { Category } from "@/lib/types";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const c = await serverGet<Category>(`/categories/${encodeURIComponent(slug)}`, 60);
  return { title: c?.data.name || "دسته‌بندی", description: c?.data.description || undefined };
}

export default async function CategoryPage({ params }: Props) {
  const { slug } = await params;
  const res = await serverGet<Category>(`/categories/${encodeURIComponent(slug)}`, 60);
  if (!res) notFound();
  const c = res.data;
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <nav className="mb-4 text-sm text-ink-400" aria-label="مسیر"><Link href="/" className="hover:text-brand-600">خانه</Link> / <Link href="/products" className="hover:text-brand-600">محصولات</Link> / <span className="font-semibold text-ink-600">{c.name}</span></nav>
      <div className="card relative mb-8 flex items-center gap-4 overflow-hidden p-5 md:gap-5 md:p-8">
        <span className="clay-icon relative z-10 h-14 w-14 shrink-0 animate-float md:h-16 md:w-16 bg-gradient-to-br from-brand-50 to-brand-100 text-3xl"><CatIcon icon={c.icon} name={c.name} /></span>
        <div className="relative z-10 min-w-0">
          <h1 className="text-2xl font-black md:text-3xl">{c.name}</h1>
          {c.description && <p className="mt-2 max-w-2xl leading-8 text-ink-500">{c.description}</p>}
        </div>
        <span aria-hidden="true" className="pointer-events-none absolute -left-10 -top-10 h-40 w-40 rounded-full bg-brand-100/70" />
      </div>
      <Suspense fallback={<PageLoader />}><CatalogBrowser category={slug} /></Suspense>
    </div>
  );
}
