import { Suspense } from "react";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { PageTitle } from "@/components/PageTitle";
import { PageLoader } from "@/components/ui";

export const metadata = { title: "جدیدترین محصولات", description: "تازه‌ترین محصولات و خدمات دیجیتال اضافه‌شده به جی‌بی استور.", alternates: { canonical: "/new" } };

export default function NewArrivalsPage() {
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="تازه‌ها" icon="sparkle" crumbs={[["/products", "محصولات"]]} subtitle="جدیدترین محصولاتی که به فروشگاه اضافه شده‌اند." />
      <Suspense fallback={<PageLoader />}><CatalogBrowser defaultSort="newest" /></Suspense>
    </div>
  );
}
