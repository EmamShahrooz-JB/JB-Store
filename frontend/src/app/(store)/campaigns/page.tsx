import Link from "next/link";
import { PageTitle } from "@/components/PageTitle";
import { CampaignCard } from "@/components/promo";
import { EmptyState } from "@/components/ui";
import { serverGet } from "@/lib/server";
import type { Campaign } from "@/lib/types";

export const metadata = { title: "جشنواره‌ها و کمپین‌ها", description: "جشنواره‌های فروش و کمپین‌های فعال و پیش‌روی جی‌بی استور.", alternates: { canonical: "/campaigns" } };

export default async function CampaignsPage() {
  const all = (await serverGet<Campaign[]>("/campaigns", 60))?.data || [];
  const live = all.filter((c) => c.state === "live");
  const upcoming = all.filter((c) => c.state === "upcoming");
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="جشنواره‌ها و کمپین‌ها" icon="fire" tone="danger" crumbs={[["/offers", "پیشنهادها"]]}
        subtitle="مجموعه‌های ویژه با زمان محدود؛ قیمت هر محصول همان قیمت زندهٔ فروشگاه است و کد تخفیف کمپین (اگر باشد) در سبد اعمال می‌شود." />
      {all.length === 0 ? (
        <EmptyState icon="fire" title="در حال حاضر جشنوارهٔ فعالی نداریم" text="برای باخبر شدن از جشنواره‌های بعدی، ربات تلگرام یا بله را به حساب خود متصل کنید."
          action={<div className="flex flex-wrap justify-center gap-2"><Link href="/sale" className="btn-primary">حراج و تخفیف‌ها</Link><Link href="/coupons" className="btn-outline">کدهای تخفیف</Link></div>} />
      ) : (
        <>
          {live.length > 0 && (
            <section>
              <h2 className="mb-4 flex items-center gap-2 text-lg font-black"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger-500" /> در جریان</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{live.map((c) => <CampaignCard key={c.id} c={c} />)}</div>
            </section>
          )}
          {upcoming.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-4 text-lg font-black">به‌زودی</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{upcoming.map((c) => <CampaignCard key={c.id} c={c} />)}</div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
