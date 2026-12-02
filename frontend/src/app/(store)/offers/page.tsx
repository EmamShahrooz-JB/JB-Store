import Link from "next/link";
import { Suspense } from "react";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { ProductGrid } from "@/components/ProductCard";
import { PageLoader, SectionTitle } from "@/components/ui";
import { serverGet } from "@/lib/server";
import type { ProductCard } from "@/lib/types";

export const metadata = { title: "پیشنهادهای ویژه", description: "محصولات منتخب و پیشنهادهای ویژهٔ جی‌بی استور.", alternates: { canonical: "/offers" } };

export default async function OffersPage() {
  const home = await serverGet<{ offers: ProductCard[] }>("/home", 60);
  const top = (home?.data.offers || []).slice(0, 4);
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="پیشنهادهای ویژه" icon="gift" tone="sun" subtitle="منتخب کارشناسان جی‌بی استور به‌همراه بیشترین تخفیف‌های امروز."
        actions={<Link href="/sale" className="btn-outline h-11"><Icon name="percent" className="h-4 w-4" /> همهٔ تخفیف‌ها</Link>} />
      {top.length > 0 && (
        <section className="mb-12">
          <SectionTitle title="داغ‌ترین تخفیف‌های امروز" href="/sale" />
          <ProductGrid items={top} />
        </section>
      )}
      <SectionTitle title="محصولات منتخب" subtitle="پیشنهاد ویژهٔ فروشگاه" />
      <Suspense fallback={<PageLoader />}>
        <CatalogBrowser locked={{ featured: "true" }} defaultSort="bestselling" hideSearch
          emptyAction={<Link href="/best-sellers" className="btn-primary">مشاهدهٔ پرفروش‌ترین‌ها</Link>} />
      </Suspense>
    </div>
  );
}
