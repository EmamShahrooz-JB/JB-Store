import Link from "next/link";
import { Suspense } from "react";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { PageTitle } from "@/components/PageTitle";
import { PageLoader } from "@/components/ui";
import { serverGet } from "@/lib/server";
import type { Category } from "@/lib/types";

type Props = { searchParams: Promise<{ q?: string }> };

export async function generateMetadata({ searchParams }: Props) {
  const { q } = await searchParams;
  return { title: q ? `جست‌وجوی «${q.slice(0, 60)}»` : "جست‌وجو", robots: { index: false, follow: true } };
}

export default async function SearchPage({ searchParams }: Props) {
  const { q = "" } = await searchParams;
  const term = q.trim().slice(0, 100);
  const cats = term ? [] : ((await serverGet<Category[]>("/categories", 60))?.data || []).filter((c) => !c.parent_id).slice(0, 10);
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title={term ? `نتایج جست‌وجو برای «${term}»` : "جست‌وجو در فروشگاه"} icon="search"
        subtitle={term ? "نتایج را با فیلتر قیمت، موجودی، تخفیف و امتیاز دقیق‌تر کنید." : "نام محصول، سرویس یا دسته را بنویسید."} />
      {!term && cats.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-2">
          <span className="text-sm font-bold text-ink-500">دسته‌های پرطرفدار:</span>
          {cats.map((c) => <Link key={c.id} href={`/category/${c.slug}`} className="chip bg-surface text-ink-700 shadow-[var(--shadow-soft)] transition hover:text-brand-700">{c.name}</Link>)}
        </div>
      )}
      <Suspense fallback={<PageLoader />}>
        <CatalogBrowser defaultSort={term ? "bestselling" : "newest"}
          emptyAction={<Link href="/best-sellers" className="btn-primary">مشاهدهٔ پرفروش‌ترین‌ها</Link>} />
      </Suspense>
    </div>
  );
}
