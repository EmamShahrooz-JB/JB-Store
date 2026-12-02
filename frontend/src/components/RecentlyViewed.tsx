"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { RECENT_KEY, useLocalIds } from "@/lib/local";
import type { ProductCard } from "@/lib/types";
import { ProductGrid } from "./ProductCard";
import { SectionTitle } from "./ui";

/** "Recently viewed" strip — IDs from this device, live prices/stock from the API. */
export function RecentlyViewedStrip({ excludeId, limit = 4 }: { excludeId?: number; limit?: number }) {
  const { ids, ready } = useLocalIds(RECENT_KEY);
  const [items, setItems] = useState<ProductCard[]>([]);
  const want = ids.filter((i) => i !== excludeId).slice(0, limit);
  const key = want.join(",");
  useEffect(() => {
    if (!ready || !key) { setItems([]); return; }
    request<ProductCard[]>(`/products?ids=${key}&page_size=${limit}`).then((r) => setItems(r.data)).catch(() => setItems([]));
  }, [ready, key, limit]);
  if (!items.length) return null;
  return (
    <section className="mt-16">
      <SectionTitle title="بازدیدهای اخیر شما" href="/recently-viewed" />
      <ProductGrid items={items} />
      <p className="mt-3 text-center text-xs text-ink-400">این فهرست فقط روی همین دستگاه نگه داشته می‌شود. <Link href="/recently-viewed" className="font-bold text-brand-600">مدیریت</Link></p>
    </section>
  );
}
