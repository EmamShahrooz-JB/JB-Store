"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { percent, toman } from "@/lib/format";
import { RECENT_KEY, useLocalIds } from "@/lib/local";
import type { ProductCard, PublicCoupon } from "@/lib/types";
import { Icon } from "./Icon";
import { ProductGrid } from "./ProductCard";
import { useSession } from "./providers";
import { SectionTitle } from "./ui";

type Rec = { basis: "history" | "recent" | "popular"; products: ProductCard[]; coupons: PublicCoupon[] };
const SUBTITLE: Record<Rec["basis"], string> = {
  history: "بر اساس خریدها و علاقه‌مندی‌های شما",
  recent: "بر اساس محصولاتی که اخیراً دیده‌اید",
  popular: "محبوب‌ترین‌های این روزها",
};

/**
 * Personalised offers: server ranks by the signed-in user's orders/wishlist (or this device's recently-viewed ids for
 * guests) and adds coupons issued only to this user. Renders nothing for guests with no history (home already shows bestsellers).
 */
export function ForYou({ limit = 4, className = "mt-16", hideWhenPopular = true }: { limit?: number; className?: string; hideWhenPopular?: boolean }) {
  const { user, loading } = useSession();
  const { ids, ready } = useLocalIds(RECENT_KEY);
  const [data, setData] = useState<Rec | null>(null);
  const seen = ids.slice(0, 12).join(",");
  useEffect(() => {
    if (loading || !ready) return;
    if (!user && !seen) { setData(null); return; }
    const ctrl = new AbortController();
    request<Rec>(`/recommendations?limit=${limit}${seen ? `&seen=${seen}` : ""}`, { signal: ctrl.signal })
      .then((r) => setData(r.data)).catch(() => {});
    return () => ctrl.abort();
  }, [user, loading, ready, seen, limit]);
  if (!data || (!data.products.length && !data.coupons.length)) return null;
  if (hideWhenPopular && data.basis === "popular" && !data.coupons.length) return null;
  return (
    <section className={className} aria-labelledby="for-you-title">
      <div id="for-you-title"><SectionTitle title="پیشنهاد ویژهٔ شما" subtitle={SUBTITLE[data.basis]} /></div>
      {data.coupons.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {data.coupons.map((c) => (
            <Link key={c.code} href="/account/coupons" className="group flex items-center gap-2 rounded-2xl bg-gradient-to-l from-bubble-100 to-brand-50 px-4 py-2.5 text-sm shadow-[var(--shadow-soft)] transition hover:-translate-y-0.5">
              <Icon name="gift" className="h-5 w-5 text-bubble-500" />
              <span className="font-bold text-ink-800">{c.type === "percent" ? `${percent(c.value)} تخفیف` : `${toman(c.value)} تخفیف`}</span>
              <code className="ltr rounded-lg bg-surface/80 px-2 py-0.5 text-xs font-black tracking-wider text-brand-700">{c.code}</code>
              <span className="text-xs text-ink-500 group-hover:text-brand-700">مخصوص شما</span>
            </Link>
          ))}
        </div>
      )}
      {data.products.length > 0 && <ProductGrid items={data.products} />}
    </section>
  );
}
