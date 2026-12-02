"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { ProductImage } from "@/components/ProductImage";
import { useToast } from "@/components/providers";
import { EmptyState, ErrorBox, Price } from "@/components/ui";
import { api } from "@/lib/api";
import { faDate } from "@/lib/format";
import type { ProductCard } from "@/lib/types";

type Alert = { product: ProductCard; created_at: string; notified_at: string | null };

export default function StockAlertsPage() {
  const toast = useToast();
  const [items, setItems] = useState<Alert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => { setError(null); api<Alert[]>("/stock-alerts").then(setItems).catch((e) => setError(e.message)); };
  useEffect(load, []);
  useEffect(() => { document.title = "اطلاع‌رسانی موجودی | جی‌بی استور"; }, []);
  const cancel = async (id: number) => {
    try {
      await api(`/stock-alerts/${id}`, { method: "DELETE" });
      setItems((xs) => (xs || []).filter((x) => x.product.id !== id));
      toast("success", "اطلاع‌رسانی لغو شد.");
    } catch (e) { toast("error", (e as Error).message); }
  };
  return (
    <div>
      <h1 className="mb-2 flex items-center gap-2 text-xl font-black md:text-2xl"><Icon name="bell" className="h-6 w-6 text-sun-500" /> موجود شد خبرم کن</h1>
      <p className="mb-5 text-sm leading-7 text-ink-500">وقتی محصولی که منتظرش هستید موجود شود، در اعلان‌های حساب و ربات‌های متصل (تلگرام/بله) به شما خبر می‌دهیم.</p>
      {error ? <ErrorBox text={error} onRetry={load} /> : items === null ? (
        <div className="card space-y-3 p-5"><div className="skeleton h-4 w-1/2" /><div className="skeleton h-4 w-1/3" /></div>
      ) : items.length === 0 ? (
        <EmptyState icon="bell" title="درخواستی ثبت نکرده‌اید" text="در صفحهٔ محصولات ناموجود، دکمهٔ «موجود شد خبرم کن» را بزنید." action={<Link href="/products" className="btn-primary">محصولات</Link>} />
      ) : (
        <ul className="space-y-3">
          {items.map(({ product: p, created_at, notified_at }) => (
            <li key={p.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <Link href={`/product/${p.slug}`} className="flex min-w-0 flex-1 items-center gap-4">
                <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-2xl"><ProductImage src={p.image_url} title={p.title} /></div>
                <div className="min-w-0">
                  <h2 className="line-clamp-1 font-extrabold">{p.title}</h2>
                  <p className="mt-1 text-xs text-ink-400">ثبت: {faDate(created_at)}</p>
                </div>
              </Link>
              <div className="flex items-center justify-between gap-3">
                {notified_at ? <span className="chip bg-mint-100 text-mint-600"><Icon name="check" className="h-3.5 w-3.5" /> موجود شد · {faDate(notified_at)}</span>
                  : p.available ? <span className="chip bg-mint-100 text-mint-600">موجود است</span> : <span className="chip bg-sun-100 text-sun-700">در انتظار موجودی</span>}
                {p.available && <Price value={p.price} />}
                <button className="btn-ghost h-10 px-3 text-xs text-ink-500 hover:text-danger-600" onClick={() => cancel(p.id)}>لغو</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
