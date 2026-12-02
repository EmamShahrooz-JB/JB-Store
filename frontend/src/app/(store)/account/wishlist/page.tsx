"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AddToCartMini } from "@/components/AddToCartMini";
import { Icon } from "@/components/Icon";
import { ProductImage } from "@/components/ProductImage";
import { useToast } from "@/components/providers";
import { RatingBadge } from "@/components/Stars";
import { EmptyState, ErrorBox, Price } from "@/components/ui";
import { api } from "@/lib/api";
import { faDigits } from "@/lib/format";
import type { ProductCard } from "@/lib/types";

type Item = ProductCard & { listed: boolean };

export default function WishlistPage() {
  const toast = useToast();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => { setError(null); api<Item[]>("/wishlist").then(setItems).catch((e) => setError(e.message)); };
  useEffect(load, []);
  useEffect(() => { document.title = "علاقه‌مندی‌ها | جی‌بی استور"; }, []);

  const remove = async (id: number) => {
    try {
      await api(`/wishlist/${id}`, { method: "DELETE" });
      setItems((xs) => (xs || []).filter((x) => x.id !== id));
      toast("success", "از علاقه‌مندی‌ها حذف شد.");
    } catch (e) { toast("error", (e as Error).message); }
  };
  const alert = async (id: number) => {
    try {
      await api("/stock-alerts", { body: { product_id: id } });
      toast("success", "به‌محض موجود شدن خبرتان می‌کنیم.");
    } catch (e) { toast("error", (e as Error).message); }
  };

  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-black md:text-2xl"><Icon name="heart" className="h-6 w-6 text-danger-600" /> علاقه‌مندی‌ها</h1>
        {items && items.length > 0 && <span className="text-sm text-ink-500">{faDigits(items.length)} محصول</span>}
      </div>
      {error ? <ErrorBox text={error} onRetry={load} /> : items === null ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="card flex gap-4 p-4"><div className="skeleton h-20 w-24" /><div className="flex-1 space-y-2"><div className="skeleton h-4 w-2/3" /><div className="skeleton h-4 w-1/3" /></div></div>)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon="heart" title="فهرست علاقه‌مندی‌ها خالی است" text="در صفحهٔ هر محصول روی «افزودن به علاقه‌مندی» بزنید تا بعداً سریع پیدایش کنید." action={<Link href="/products" className="btn-primary">گشتن در محصولات</Link>} />
      ) : (
        <ul className="space-y-3">
          {items.map((p) => (
            <li key={p.id} className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
              <Link href={p.listed ? `/product/${p.slug}` : "#"} className="flex min-w-0 flex-1 items-center gap-4" aria-disabled={!p.listed}>
                <div className="relative h-20 w-24 shrink-0 overflow-hidden rounded-2xl"><ProductImage src={p.image_url} title={p.title} /></div>
                <div className="min-w-0">
                  <h2 className="line-clamp-2 font-extrabold leading-7">{p.title}</h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <RatingBadge rating={p.rating} count={p.review_count} />
                    {!p.listed ? <span className="chip bg-ink-100 text-ink-500">دیگر فروخته نمی‌شود</span> : !p.available ? <span className="chip bg-ink-100 text-ink-600">ناموجود</span> : p.discount_percent ? <span className="chip bg-danger-50 text-danger-600">تخفیف‌دار</span> : null}
                  </div>
                </div>
              </Link>
              <div className="flex items-center justify-between gap-3 sm:justify-end">
                {p.listed && <Price value={p.price} compare={p.compare_at_price} />}
                <div className="flex gap-2">
                  {p.listed && (p.available ? <AddToCartMini product={p} /> : <button className="btn-outline h-10 px-3 text-xs" onClick={() => alert(p.id)}><Icon name="bell" className="h-4 w-4" /> خبرم کن</button>)}
                  <button className="btn-ghost h-10 w-10 px-0 text-ink-400 hover:text-danger-600" onClick={() => remove(p.id)} aria-label={`حذف ${p.title}`}><Icon name="trash" className="h-4 w-4" /></button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
