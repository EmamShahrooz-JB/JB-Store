import Link from "next/link";
import { PageTitle } from "@/components/PageTitle";
import { CouponCard } from "@/components/promo";
import { Icon } from "@/components/Icon";
import { EmptyState } from "@/components/ui";
import { serverGet } from "@/lib/server";
import type { PublicCoupon } from "@/lib/types";

export const metadata = { title: "کدهای تخفیف", description: "کدهای تخفیف فعال و عمومی جی‌بی استور با شرایط کامل و شفاف.", alternates: { canonical: "/coupons" } };

export default async function CouponsPage() {
  const coupons = (await serverGet<PublicCoupon[]>("/coupons/public", 60))?.data || [];
  return (
    <div className="mx-auto max-w-5xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="کدهای تخفیف" icon="tag" tone="sun" crumbs={[["/offers", "پیشنهادها"]]}
        subtitle="کد را کپی کنید و در سبد خرید وارد کنید. مبلغ نهایی تخفیف همیشه در سبد و پیش از پرداخت نمایش داده می‌شود." />
      {coupons.length === 0 ? (
        <EmptyState icon="tag" title="فعلاً کد تخفیف عمومی فعالی نداریم" text="کدهای اختصاصی شما (در صورت وجود) در حساب کاربری نمایش داده می‌شوند."
          action={<div className="flex flex-wrap justify-center gap-2"><Link href="/account/coupons" className="btn-primary">کدهای من</Link><Link href="/sale" className="btn-outline">محصولات تخفیف‌دار</Link></div>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">{coupons.map((c) => <CouponCard key={c.code} c={c} />)}</div>
      )}
      <div className="card mt-8 flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center">
        <span className="clay-icon h-12 w-12 shrink-0 bg-gradient-to-br from-bubble-100 to-brand-50 text-bubble-500"><Icon name="gift" className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-extrabold">کدهای اختصاصی و تاریخچهٔ استفاده</h2>
          <p className="mt-1 text-sm leading-7 text-ink-500">کدهایی که فقط برای شما صادر شده و مبلغی که تا امروز با کدهای تخفیف صرفه‌جویی کرده‌اید را در حساب کاربری ببینید.</p>
        </div>
        <Link href="/account/coupons" className="btn-outline shrink-0">کدهای من</Link>
      </div>
    </div>
  );
}
