"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { faDigits } from "@/lib/format";
import type { ProductCard } from "@/lib/types";
import { Icon } from "./Icon";
import { ProductGrid } from "./ProductCard";
import { CardSkeleton, EmptyState, ErrorBox, Pagination } from "./ui";

const SORTS = [["newest", "جدیدترین"], ["bestselling", "پرفروش‌ترین"], ["discount", "بیشترین تخفیف"], ["price_asc", "ارزان‌ترین"], ["price_desc", "گران‌ترین"]];

export function CatalogBrowser({ category, initial, initialTotal }: { category?: string; initial?: ProductCard[]; initialTotal?: number }) {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const q = sp.get("q") || "";
  const sort = sp.get("sort") || "newest";
  const page = Number(sp.get("page") || 1);
  const featured = sp.get("featured");
  const [items, setItems] = useState<ProductCard[] | null>(initial ?? null);
  const [meta, setMeta] = useState({ total: initialTotal ?? 0, pages: 1 });
  const [error, setError] = useState<string | null>(null);
  const [term, setTerm] = useState(q);
  const [tick, setTick] = useState(0);

  useEffect(() => setTerm(q), [q]);

  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams({ sort, page: String(page), page_size: "24" });
    if (q) params.set("q", q);
    if (category) params.set("category", category);
    if (featured) params.set("featured", featured);
    setError(null);
    request<ProductCard[]>(`/products?${params}`, { signal: ctrl.signal })
      .then((r) => { setItems(r.data); setMeta({ total: r.meta?.total ?? 0, pages: r.meta?.pages ?? 1 }); })
      .catch((e) => { if (e.name !== "AbortError") setError(e.message); });
    return () => ctrl.abort();
  }, [q, sort, page, category, featured, tick]);

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(sp.toString());
    if (v) p.set(k, v); else p.delete(k);
    if (k !== "page") p.delete("page");
    router.push(`${pathname}?${p}`, { scroll: k === "page" });
  };

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center">
        <form className="relative flex-1" onSubmit={(e) => { e.preventDefault(); setParam("q", term.trim() || null); }} role="search">
          <input className="input h-12 rounded-full pr-12" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="جست‌وجو در محصولات…" aria-label="جست‌وجو" />
          <Icon name="search" className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-400" />
        </form>
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
          <Icon name="filter" className="h-4 w-4 shrink-0 text-ink-400" />
          {SORTS.map(([k, label]) => (
            <button key={k} onClick={() => setParam("sort", k === "newest" ? null : k)}
              className={`whitespace-nowrap rounded-2xl px-4 py-2 text-sm transition-all duration-300 ${sort === k ? "-translate-y-0.5 bg-gradient-to-b from-brand-400 to-brand-600 font-bold text-white shadow-[0_10px_16px_-8px_rgb(101_66_245/0.75),inset_0_2px_3px_rgb(255_255_255/0.45),inset_0_-4px_6px_rgb(44_26_122/0.35)]" : "card font-semibold text-ink-600 hover:-translate-y-0.5 hover:text-brand-700"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-4 flex items-center gap-2 text-sm text-ink-500">
        {q && <span className="chip bg-brand-50 text-brand-700">«{q}» <button onClick={() => setParam("q", null)} aria-label="حذف جست‌وجو"><Icon name="x" className="h-3.5 w-3.5" /></button></span>}
        {featured && <span className="chip bg-sun-100 text-sun-600">منتخب <button onClick={() => setParam("featured", null)} aria-label="حذف فیلتر"><Icon name="x" className="h-3.5 w-3.5" /></button></span>}
        {items && <span>{faDigits(meta.total)} محصول</span>}
      </div>
      {error ? (
        <ErrorBox text={error} onRetry={() => setTick((t) => t + 1)} />
      ) : items === null ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon="search" title="محصولی پیدا نشد" text={q ? "عبارت دیگری را جست‌وجو کنید یا فیلترها را بردارید." : "در این بخش هنوز محصولی منتشر نشده است."} />
      ) : (
        <>
          <ProductGrid items={items} />
          <Pagination page={page} pages={meta.pages} onChange={(p) => setParam("page", String(p))} />
        </>
      )}
    </div>
  );
}
