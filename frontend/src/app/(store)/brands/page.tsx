import Link from "next/link";
import { PageTitle } from "@/components/PageTitle";
import { EmptyState } from "@/components/ui";
import { faDigits } from "@/lib/format";
import { serverGet } from "@/lib/server";
import type { Brand } from "@/lib/types";

export const metadata = { title: "برندها", description: "خرید محصولات دیجیتال بر اساس برند: گیفت کارت، اشتراک و بازی از برندهای معتبر جهانی.", alternates: { canonical: "/brands" } };

export default async function BrandsPage() {
  const brands = (await serverGet<Brand[]>("/brands", 60))?.data || [];
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="برندها" icon="badge" crumbs={[["/products", "محصولات"]]} subtitle="محصولات هر برند را یک‌جا ببینید؛ قیمت‌ها زنده و بر اساس نرخ روز محاسبه می‌شوند." />
      {brands.length === 0 ? (
        <EmptyState icon="badge" title="هنوز برندی ثبت نشده است" text="به‌زودی محصولات بر اساس برند هم قابل مرور خواهند بود." action={<Link href="/categories" className="btn-primary">مرور دسته‌بندی‌ها</Link>} />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-5">
          {brands.map((b) => (
            <li key={b.id}>
              <Link href={`/brand/${encodeURIComponent(b.slug)}`} className="card group flex h-full flex-col items-center gap-3 p-5 text-center transition hover:-translate-y-1">
                <span className="clay-icon grid h-20 w-20 place-items-center overflow-hidden bg-gradient-to-br from-surface to-brand-50 text-2xl font-black text-brand-700 transition group-hover:scale-105">
                  {b.logo_url
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={b.logo_url} alt={`لوگوی ${b.name}`} className="h-full w-full object-contain p-3" loading="lazy" />
                    : (b.name_en || b.name).charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-extrabold">{b.name}</h2>
                  {b.name_en && <p className="ltr truncate text-xs text-ink-400">{b.name_en}</p>}
                </div>
                <span className="chip mt-auto bg-ink-50 text-ink-500">{faDigits(b.product_count || 0)} محصول</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
