import { Suspense } from "react";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { PageLoader } from "@/components/ui";

export const metadata = { title: "همه محصولات" };

export default function ProductsPage() {
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <h1 className="mb-6 flex items-center gap-3 text-2xl font-black md:text-3xl">
        <span className="h-9 w-2.5 rounded-full bg-gradient-to-b from-brand-400 to-bubble-500" aria-hidden="true" /> همه محصولات
      </h1>
      <Suspense fallback={<PageLoader />}><CatalogBrowser /></Suspense>
    </div>
  );
}
