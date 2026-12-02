import Link from "next/link";
import { Suspense } from "react";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { PageTitle } from "@/components/PageTitle";
import { PageLoader } from "@/components/ui";

export const metadata = { title: "حراج و تخفیف‌ها", description: "همهٔ محصولات تخفیف‌دار جی‌بی استور با بیشترین درصد تخفیف.", alternates: { canonical: "/sale" } };

export default function SalePage() {
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="حراج و تخفیف‌ها" icon="percent" tone="danger" crumbs={[["/products", "محصولات"]]} subtitle="همهٔ محصولاتی که هم‌اکنون تخفیف دارند؛ قیمت‌ها زنده و بر اساس نرخ روز محاسبه می‌شوند." />
      <Suspense fallback={<PageLoader />}>
        <CatalogBrowser locked={{ on_sale: "true" }} defaultSort="discount"
          emptyAction={<Link href="/offers" className="btn-primary">پیشنهادهای ویژه</Link>} />
      </Suspense>
    </div>
  );
}
