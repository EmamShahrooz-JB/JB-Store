"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AddToCartMini } from "@/components/AddToCartMini";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { ProductImage } from "@/components/ProductImage";
import { Stars } from "@/components/Stars";
import { EmptyState, ErrorBox, Price } from "@/components/ui";
import { api } from "@/lib/api";
import { COMPARE_KEY, COMPARE_MAX, readIds, setIds, useLocalIds } from "@/lib/local";
import { faDigits, percent } from "@/lib/format";
import type { ProductCard, ProductDetail } from "@/lib/types";

type D = ProductDetail & { related?: ProductCard[] };

export function CompareView() {
  const { ids, ready } = useLocalIds(COMPARE_KEY);
  const [items, setItems] = useState<D[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [onlyDiff, setOnlyDiff] = useState(false);
  const key = ids.join(",");

  useEffect(() => {
    if (!ready) return;
    if (!key) { setItems([]); return; }
    setError(null);
    (async () => {
      try {
        // Cards give us slugs (and drop products that were unpublished); details give specs.
        const cards = await api<ProductCard[]>(`/products?ids=${key}&page_size=${COMPARE_MAX}`);
        const details = await Promise.all(cards.map((c) => api<D>(`/products/${encodeURIComponent(c.slug)}`).catch(() => null)));
        const ok = details.filter(Boolean) as D[];
        if (ok.length !== readIds(COMPARE_KEY).length) setIds(COMPARE_KEY, ok.map((d) => d.id)); // prune removed products
        setItems(ok);
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [ready, key]);

  const remove = (id: number) => setIds(COMPARE_KEY, ids.filter((x) => x !== id));
  const labels = Array.from(new Set((items || []).flatMap((p) => p.specs.map((s) => s.label))));
  const specOf = (p: D, label: string) => p.specs.find((s) => s.label === label)?.value || "—";
  const rows: { label: string; render: (p: D) => React.ReactNode; raw: (p: D) => string }[] = [
    { label: "قیمت", render: (p) => <Price value={p.price} compare={p.compare_at_price} />, raw: (p) => p.price || "" },
    { label: "تخفیف", render: (p) => (p.discount_percent ? <span className="chip bg-danger-50 text-danger-600">٪{percent(p.discount_percent)}</span> : "—"), raw: (p) => String(p.discount_percent || "") },
    { label: "امتیاز کاربران", render: (p) => (p.rating ? <span className="inline-flex items-center gap-1.5"><Stars value={Number(p.rating)} size="h-3.5 w-3.5" /> {faDigits(p.rating)} <span className="text-xs text-ink-400">({faDigits(p.review_count || 0)})</span></span> : <span className="text-ink-400">بدون نظر</span>), raw: (p) => p.rating || "" },
    { label: "موجودی", render: (p) => (p.available ? <span className="font-bold text-mint-600">{p.stock_state === "low" ? "موجودی محدود" : "موجود"}</span> : <span className="text-ink-400">ناموجود</span>), raw: (p) => `${p.available}${p.stock_state}` },
    { label: "زمان تحویل", render: (p) => p.delivery_time || "—", raw: (p) => p.delivery_time || "" },
    { label: "دسته‌بندی", render: (p) => (p.category ? <Link href={`/category/${p.category.slug}`} className="text-brand-600 hover:underline">{p.category.name}</Link> : "—"), raw: (p) => p.category?.name || "" },
    { label: "تنوع (پلن/ریجن)", render: (p) => (p.variants.length ? faDigits(p.variants.length) + " گزینه" : "—"), raw: (p) => String(p.variants.length) },
    ...labels.map((l) => ({ label: l, render: (p: D) => specOf(p, l), raw: (p: D) => specOf(p, l) })),
  ];
  const visibleRows = onlyDiff && items && items.length > 1 ? rows.filter((r) => new Set(items.map(r.raw)).size > 1) : rows;

  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="مقایسهٔ محصولات" icon="compare" subtitle={`تا ${faDigits(COMPARE_MAX)} محصول را کنار هم ببینید. قیمت و موجودی زنده از فروشگاه خوانده می‌شود.`}
        actions={items && items.length > 0 ? <button className="btn-outline h-11 text-danger-600" onClick={() => setIds(COMPARE_KEY, [])}><Icon name="trash" className="h-4 w-4" /> پاک کردن همه</button> : undefined} />
      {error ? <ErrorBox text={error} /> : items === null ? (
        <div className="card grid grid-cols-2 gap-4 p-5 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="space-y-3"><div className="skeleton aspect-[4/3]" /><div className="skeleton h-4 w-3/4" /></div>)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon="compare" title="فهرست مقایسه خالی است" text="در صفحهٔ هر محصول روی «مقایسه» بزنید تا اینجا کنار هم قرار بگیرند." action={<Link href="/products" className="btn-primary">رفتن به محصولات</Link>} />
      ) : (
        <>
          <label className="mb-3 inline-flex cursor-pointer items-center gap-2 text-sm font-bold text-ink-600">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand-600)]" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} /> فقط تفاوت‌ها
          </label>
          <div className="card overflow-x-auto">
            <table className="border-collapse text-sm" style={{ width: `${144 + items.length * 240}px`, minWidth: "100%" }}>
              <thead>
                <tr>
                  <th className="sticky right-0 z-10 w-36 bg-surface p-4 text-right align-bottom text-xs text-ink-400">{faDigits(items.length)} محصول</th>
                  {items.map((p) => (
                    <th key={p.id} className="w-[240px] p-4 align-top font-normal">
                      <div className="relative mx-auto max-w-[220px]">
                        <button onClick={() => remove(p.id)} className="absolute -left-1 -top-1 z-10 grid h-8 w-8 place-items-center rounded-full bg-surface text-ink-500 shadow-[var(--shadow-soft)] transition hover:text-danger-600" aria-label={`حذف ${p.title} از مقایسه`}><Icon name="x" className="h-4 w-4" /></button>
                        <Link href={`/product/${p.slug}`} className="group block">
                          <div className="relative aspect-[4/3] overflow-hidden rounded-2xl"><ProductImage src={p.image_url} title={p.title} className="transition duration-500 group-hover:scale-105" /></div>
                          <div className="mt-3 line-clamp-2 text-right text-sm font-extrabold leading-6 group-hover:text-brand-700">{p.title}</div>
                        </Link>
                        <div className="mt-3"><AddToCartMini product={p} /></div>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-dashed divide-ink-100">
                {visibleRows.map((r) => (
                  <tr key={r.label} className="transition hover:bg-brand-50/40">
                    <th scope="row" className="sticky right-0 bg-surface p-4 text-right text-xs font-bold text-ink-500">{r.label}</th>
                    {items.map((p) => <td key={p.id} className="p-4 align-top">{r.render(p)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {items.length < COMPARE_MAX && <p className="mt-4 text-center text-sm text-ink-500">می‌توانید {faDigits(COMPARE_MAX - items.length)} محصول دیگر اضافه کنید. <Link href="/products" className="font-bold text-brand-600">افزودن محصول</Link></p>}
        </>
      )}
    </div>
  );
}
