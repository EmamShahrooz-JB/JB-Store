"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { ProductGrid } from "@/components/ProductCard";
import { CardSkeleton, EmptyState, ErrorBox } from "@/components/ui";
import { request } from "@/lib/api";
import { RECENT_KEY, RECENT_MAX, setIds, useLocalIds } from "@/lib/local";
import type { ProductCard } from "@/lib/types";

export function RecentView() {
  const { ids, ready } = useLocalIds(RECENT_KEY);
  const [items, setItems] = useState<ProductCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    if (!ready) return;
    if (!key) { setItems([]); return; }
    request<ProductCard[]>(`/products?ids=${key}&page_size=${RECENT_MAX}`).then((r) => setItems(r.data)).catch((e) => setError(e.message));
  }, [ready, key]);
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="بازدیدهای اخیر" icon="history" subtitle="محصولاتی که اخیراً روی همین دستگاه دیده‌اید؛ قیمت و موجودی همین حالا به‌روز شده است."
        actions={items && items.length > 0 ? <button className="btn-outline h-11 text-danger-600" onClick={() => setIds(RECENT_KEY, [])}><Icon name="trash" className="h-4 w-4" /> پاک کردن تاریخچه</button> : undefined} />
      {error ? <ErrorBox text={error} /> : items === null ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon="history" title="هنوز محصولی ندیده‌اید" text="محصولاتی که مشاهده می‌کنید اینجا جمع می‌شوند تا راحت به آن‌ها برگردید." action={<Link href="/best-sellers" className="btn-primary">پرفروش‌ترین‌ها</Link>} />
      ) : (
        <ProductGrid items={items} />
      )}
    </div>
  );
}
