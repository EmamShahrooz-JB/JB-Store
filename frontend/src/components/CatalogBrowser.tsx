"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { track } from "@/lib/track";
import { faDigits, groupDigits, toLatinDigits, toman } from "@/lib/format";
import type { ProductCard } from "@/lib/types";
import { Icon } from "./Icon";
import { ProductGrid } from "./ProductCard";
import { Switch } from "./Switch";
import { CardSkeleton, EmptyState, ErrorBox, Pagination } from "./ui";

const SORTS = [["newest", "جدیدترین"], ["bestselling", "پرفروش‌ترین"], ["rating", "محبوب‌ترین"], ["discount", "بیشترین تخفیف"], ["price_asc", "ارزان‌ترین"], ["price_desc", "گران‌ترین"]];
const FILTER_KEYS = ["min_price", "max_price", "in_stock", "on_sale", "min_rating"] as const;

/**
 * Product listing with URL-synced search, sort and advanced filters.
 * `locked` params are always sent and hidden from the UI (e.g. /sale locks on_sale); `defaultSort` sets the landing sort.
 */
export function CatalogBrowser({ category, locked, defaultSort = "newest", hideSearch, emptyAction }: {
  category?: string; locked?: Record<string, string>; defaultSort?: string; hideSearch?: boolean; emptyAction?: React.ReactNode;
}) {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const q = sp.get("q") || "";
  const sort = sp.get("sort") || defaultSort;
  const page = Number(sp.get("page") || 1);
  const featured = sp.get("featured");
  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, sp.get(k) || ""])) as Record<(typeof FILTER_KEYS)[number], string>;
  const activeFilters = FILTER_KEYS.filter((k) => filters[k] && !(locked && k in locked));
  const [items, setItems] = useState<ProductCard[] | null>(null);
  const [meta, setMeta] = useState({ total: 0, pages: 1 });
  const [error, setError] = useState<string | null>(null);
  const [term, setTerm] = useState(q);
  const [tick, setTick] = useState(0);
  const [panel, setPanel] = useState(false);
  const [price, setPrice] = useState({ min: filters.min_price, max: filters.max_price });
  const lockedKey = JSON.stringify(locked || {});
  const filterKey = FILTER_KEYS.map((k) => filters[k]).join("|");

  useEffect(() => setTerm(q), [q]);
  useEffect(() => setPrice({ min: filters.min_price, max: filters.max_price }), [filters.min_price, filters.max_price]);

  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams({ sort, page: String(page), page_size: "24" });
    if (q) params.set("q", q);
    if (category) params.set("category", category);
    if (featured) params.set("featured", featured);
    FILTER_KEYS.forEach((k) => { if (filters[k]) params.set(k, k === "in_stock" || k === "on_sale" ? "true" : filters[k]); });
    Object.entries(JSON.parse(lockedKey) as Record<string, string>).forEach(([k, v]) => params.set(k, v));
    setError(null);
    setItems(null);
    request<ProductCard[]>(`/products?${params}`, { signal: ctrl.signal })
      .then((r) => {
        setItems(r.data); setMeta({ total: r.meta?.total ?? 0, pages: r.meta?.pages ?? 1 });
        if (q && page === 1) track({ type: "search", q: q.trim().toLowerCase().slice(0, 100), results: r.meta?.total ?? r.data.length });
      })
      .catch((e) => { if (e.name !== "AbortError") setError(e.message); });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, sort, page, category, featured, filterKey, lockedKey, tick]);

  const push = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(sp.toString());
    Object.entries(patch).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
    if (!("page" in patch)) p.delete("page");
    const s = p.toString();
    router.push(`${pathname}${s ? "?" + s : ""}`, { scroll: "page" in patch });
  };
  const setParam = (k: string, v: string | null) => push({ [k]: v });
  const applyPrice = () => {
    const clean = (v: string) => toLatinDigits(v).replace(/[^\d]/g, "").replace(/^0+/, "");
    push({ min_price: clean(price.min) || null, max_price: clean(price.max) || null });
  };
  const clearAll = () => push(Object.fromEntries([...FILTER_KEYS, "q", "featured"].map((k) => [k, null])));
  const LABELS: Record<string, string> = {
    min_price: `از ${toman(filters.min_price || 0)}`, max_price: `تا ${toman(filters.max_price || 0)}`, in_stock: "فقط موجود",
    on_sale: "تخفیف‌دار", min_rating: `امتیاز ${faDigits(filters.min_rating)}+`,
  };

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        {!hideSearch && (
          <form className="relative flex-1" onSubmit={(e) => { e.preventDefault(); setParam("q", term.trim() || null); }} role="search">
            <input className="input h-12 rounded-full pr-12" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="جست‌وجو در محصولات…" aria-label="جست‌وجو" />
            <Icon name="search" className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-400" />
          </form>
        )}
        <div className={`flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none ${hideSearch ? "flex-1" : ""}`}>
          <button onClick={() => setPanel((v) => !v)} aria-expanded={panel} aria-controls="catalog-filters"
            className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl px-4 py-2 text-sm font-bold transition ${panel || activeFilters.length ? "bg-inverse text-on-inverse" : "card text-ink-700 hover:-translate-y-0.5"}`}>
            <Icon name="filter" className="h-4 w-4" /> فیلترها
            {activeFilters.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-sun-400 px-1 text-[11px] text-night-900">{faDigits(activeFilters.length)}</span>}
          </button>
          {SORTS.map(([k, label]) => (
            <button key={k} onClick={() => setParam("sort", k === defaultSort ? null : k)} aria-pressed={sort === k}
              className={`whitespace-nowrap rounded-2xl px-4 py-2 text-sm transition-all duration-300 ${sort === k ? "-translate-y-0.5 bg-gradient-to-b from-brand-400 to-brand-solid font-bold text-white shadow-[0_10px_16px_-8px_rgb(101_66_245/0.75),inset_0_2px_3px_rgb(255_255_255/0.45),inset_0_-4px_6px_rgb(44_26_122/0.35)]" : "card font-semibold text-ink-600 hover:-translate-y-0.5 hover:text-brand-700"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {panel && (
        <div id="catalog-filters" className="card animate-rise mb-5 grid gap-5 p-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <fieldset>
            <legend className="mb-2 text-xs font-black text-ink-500">محدودهٔ قیمت (تومان)</legend>
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); applyPrice(); }}>
              <input className="input h-11 min-w-0" inputMode="numeric" placeholder="از" aria-label="حداقل قیمت" value={price.min ? groupDigits(toLatinDigits(price.min).replace(/[^\d]/g, "")) : ""} onChange={(e) => setPrice((p) => ({ ...p, min: e.target.value }))} />
              <span className="text-ink-300">—</span>
              <input className="input h-11 min-w-0" inputMode="numeric" placeholder="تا" aria-label="حداکثر قیمت" value={price.max ? groupDigits(toLatinDigits(price.max).replace(/[^\d]/g, "")) : ""} onChange={(e) => setPrice((p) => ({ ...p, max: e.target.value }))} />
              <button className="btn-primary h-11 shrink-0 px-4">اعمال</button>
            </form>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-xs font-black text-ink-500">وضعیت</legend>
            <div className="flex flex-col gap-2.5 text-sm font-semibold text-ink-700">
              {!(locked && "in_stock" in locked) && (
                <Switch size="sm" checked={!!filters.in_stock} onChange={(v) => setParam("in_stock", v ? "1" : null)} label="فقط کالاهای موجود" />
              )}
              {!(locked && "on_sale" in locked) && (
                <Switch size="sm" checked={!!filters.on_sale} onChange={(v) => setParam("on_sale", v ? "1" : null)} label="فقط تخفیف‌دارها" />
              )}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-xs font-black text-ink-500">حداقل امتیاز کاربران</legend>
            <div className="flex flex-wrap gap-1.5">
              {["", "4", "3", "2"].map((v) => (
                <button key={v || "all"} onClick={() => setParam("min_rating", v || null)} aria-pressed={filters.min_rating === v}
                  className={`rounded-xl px-3 py-2 text-xs font-bold transition ${filters.min_rating === v ? "bg-sun-400 text-night-900 shadow-[inset_0_2px_3px_rgb(255_255_255/0.5)]" : "bg-ink-50 text-ink-600 hover:bg-sun-100"}`}>
                  {v ? <>{faDigits(v)} <Icon name="star" filled className="inline-block h-3 w-3" /> به بالا</> : "همه"}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-ink-500">
        {q && <span className="chip bg-brand-50 text-brand-700">«{q}» <button onClick={() => setParam("q", null)} aria-label="حذف جست‌وجو"><Icon name="x" className="h-3.5 w-3.5" /></button></span>}
        {featured && <span className="chip bg-sun-100 text-sun-600">منتخب <button onClick={() => setParam("featured", null)} aria-label="حذف فیلتر"><Icon name="x" className="h-3.5 w-3.5" /></button></span>}
        {activeFilters.map((k) => (
          <span key={k} className="chip bg-ink-100 text-ink-700">{LABELS[k]} <button onClick={() => setParam(k, null)} aria-label={`حذف فیلتر ${LABELS[k]}`}><Icon name="x" className="h-3.5 w-3.5" /></button></span>
        ))}
        {(activeFilters.length > 0 || q || featured) && <button onClick={clearAll} className="text-xs font-bold text-danger-600 hover:underline">حذف همه</button>}
        {items && <span className="mr-auto">{faDigits(meta.total)} محصول</span>}
      </div>
      {error ? (
        <ErrorBox text={error} onRetry={() => setTick((t) => t + 1)} />
      ) : items === null ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon="search" title="محصولی پیدا نشد"
          text={q || activeFilters.length ? "عبارت دیگری را جست‌وجو کنید یا برخی فیلترها را بردارید." : "در این بخش هنوز محصولی منتشر نشده است."}
          action={q || activeFilters.length ? <button onClick={clearAll} className="btn-primary">حذف فیلترها</button> : emptyAction} />
      ) : (
        <>
          <ProductGrid items={items} cascade />
          <Pagination page={page} pages={meta.pages} onChange={(p) => setParam("page", String(p))} />
        </>
      )}
    </div>
  );
}
