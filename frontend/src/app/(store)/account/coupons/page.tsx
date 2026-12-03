"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { CouponCard } from "@/components/promo";
import { EmptyState, ErrorBox, Pagination } from "@/components/ui";
import { request } from "@/lib/api";
import { faDateTime, toman } from "@/lib/format";
import type { PublicCoupon } from "@/lib/types";

type Usage = { code: string; order_number: string; order_status: string; discount: string; status: string; created_at: string };
type Mine = { available: PublicCoupon[]; history: Usage[]; total_saved: string };
const USAGE_FA: Record<string, [string, string]> = {
  consumed: ["استفاده شد", "bg-mint-100 text-mint-600"], reserved: ["رزرو برای سفارش", "bg-sun-100 text-sun-700"], released: ["آزاد شد", "bg-ink-100 text-ink-500"],
};

export default function MyCouponsPage() {
  const [data, setData] = useState<Mine | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    request<Mine>(`/coupons/mine?page=${page}`).then((r) => { setData(r.data); setPages(r.meta?.pages ?? 1); }).catch((e) => setError(e.message));
  }, [page]);
  useEffect(load, [load]);
  useEffect(() => { document.title = "کدهای تخفیف من | جی‌بی استور"; }, []);
  if (error) return <ErrorBox text={error} onRetry={load} />;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-black md:text-2xl"><Icon name="tag" className="h-6 w-6 text-sun-600" /> کدهای تخفیف من</h1>
          <p className="mt-1 text-sm text-ink-500">کدهای قابل استفاده برای شما و تاریخچهٔ استفاده از کدها.</p>
        </div>
        <div className="card flex items-center gap-3 px-4 py-3">
          <Icon name="coin" className="h-6 w-6 text-mint-600" />
          <div><div className="text-xs text-ink-400">مجموع صرفه‌جویی</div><b className="text-mint-600">{data ? toman(data.total_saved) : "…"}</b></div>
        </div>
      </div>
      <section>
        <h2 className="mb-3 font-bold">قابل استفاده</h2>
        {data === null ? <div className="grid gap-4 md:grid-cols-2">{[0, 1].map((i) => <div key={i} className="skeleton h-36 rounded-3xl" />)}</div>
          : data.available.length === 0 ? (
            <EmptyState icon="tag" title="فعلاً کد فعالی برای شما نیست" text="کدهای اختصاصی جشنواره‌ها و باشگاه مشتریان اینجا نمایش داده می‌شوند." action={<Link href="/account/club" className="btn-primary">باشگاه مشتریان</Link>} />
          ) : <div className="grid gap-4 md:grid-cols-2">{data.available.map((c) => <CouponCard key={c.code} c={c} />)}</div>}
      </section>
      <section className="card overflow-hidden">
        <h2 className="border-b border-ink-100 px-5 py-4 font-bold">تاریخچهٔ استفاده</h2>
        {data === null ? <div className="space-y-3 p-5"><div className="skeleton h-4 w-1/2" /><div className="skeleton h-4 w-1/3" /></div>
          : data.history.length === 0 ? <p className="p-6 text-center text-sm text-ink-400">هنوز از کد تخفیفی استفاده نکرده‌اید.</p> : (
            <ul className="divide-y divide-ink-100">
              {data.history.map((u, i) => {
                const [label, tone] = USAGE_FA[u.status] || [u.status, "bg-ink-100 text-ink-500"];
                return (
                  <li key={`${u.order_number}-${i}`} className="flex flex-wrap items-center gap-3 px-5 py-3.5 text-sm">
                    <code className="ltr rounded-lg bg-ink-50 px-2 py-1 font-black tracking-wider">{u.code}</code>
                    <span className={`chip ${tone}`}>{label}</span>
                    <Link href={`/account/orders/${u.order_number}`} className="ltr text-xs font-bold text-brand-600">{u.order_number}</Link>
                    <span className="text-xs text-ink-400">{faDateTime(u.created_at)}</span>
                    <b className="mr-auto text-mint-600">−{toman(u.discount)}</b>
                  </li>
                );
              })}
            </ul>
          )}
        {pages > 1 && <div className="p-4"><Pagination page={page} pages={pages} onChange={setPage} /></div>}
      </section>
    </div>
  );
}
