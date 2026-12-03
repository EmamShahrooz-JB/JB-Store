import Link from "next/link";
import { Suspense } from "react";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { ForYou } from "@/components/ForYou";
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
      <nav aria-label="پیشنهادها" className="mb-8 grid gap-3 sm:grid-cols-3">
        {([["/campaigns", "fire", "جشنواره‌ها", "مجموعه‌های ویژه با زمان محدود", "from-danger-50 to-bubble-100 text-danger-600"],
          ["/coupons", "tag", "کدهای تخفیف", "کدهای عمومی فعال با شرایط کامل", "from-sun-100 to-surface text-sun-700"],
          ["/account/club", "star", "باشگاه مشتریان", "امتیاز بگیرید و تخفیف بگیرید", "from-brand-50 to-surface text-brand-700"]] as const).map(([href, icon, title, text, tone]) => (
          <Link key={href} href={href} className="card group flex items-center gap-3 p-4 transition hover:-translate-y-0.5">
            <span className={`clay-icon h-12 w-12 shrink-0 bg-gradient-to-br ${tone}`}><Icon name={icon} className="h-6 w-6" /></span>
            <span className="min-w-0"><b className="block">{title}</b><span className="text-xs text-ink-500">{text}</span></span>
            <Icon name="chevron" className="mr-auto h-4 w-4 text-ink-300 transition group-hover:text-brand-600" />
          </Link>
        ))}
      </nav>
      <ForYou className="mb-12" hideWhenPopular />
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
