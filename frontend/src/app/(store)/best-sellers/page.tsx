import { Suspense } from "react";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { PageTitle } from "@/components/PageTitle";
import { PageLoader } from "@/components/ui";

export const metadata = { title: "پرفروش‌ترین محصولات", description: "محبوب‌ترین گیفت‌کارت‌ها، اشتراک‌ها و خدمات دیجیتال جی‌بی استور بر اساس فروش واقعی.", alternates: { canonical: "/best-sellers" } };

export default function BestSellersPage() {
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="پرفروش‌ترین‌ها" icon="fire" tone="danger" crumbs={[["/products", "محصولات"]]} subtitle="رتبه‌بندی بر اساس تعداد فروش واقعی؛ همیشه به‌روز." />
      <Suspense fallback={<PageLoader />}><CatalogBrowser defaultSort="bestselling" /></Suspense>
    </div>
  );
}
