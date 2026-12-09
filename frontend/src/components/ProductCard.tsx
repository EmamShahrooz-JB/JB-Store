import type { CSSProperties } from "react";
import { Icon } from "./Icon";
import Link from "next/link";
import type { ProductCard as P } from "@/lib/types";
import { percent, toman } from "@/lib/format";
import { Reveal, Tilt } from "./motion";
import { ProductImage } from "./ProductImage";
import { RatingBadge } from "./Stars";

export function ProductCard({ p }: { p: P }) {
  return (
    <Tilt max={6} className="h-full">
      <Link href={`/product/${p.slug}`}
        className="card card-hover group flex h-full flex-col p-2.5 hover:shadow-[0_28px_46px_-30px_rgb(101_66_245/0.65)]">
        <div className="shine-host relative aspect-[4/3] overflow-hidden rounded-[1.25rem] shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.7),0_10px_18px_-12px_rgb(82_48_214/0.5)]">
          <ProductImage src={p.image_url} title={p.title} className="transition duration-700 ease-out group-hover:scale-110 group-hover:rotate-1" />
          <div className="absolute right-2.5 top-2.5 flex flex-col items-start gap-1.5">
            {p.discount_percent ? <span className="chip bg-danger-solid text-white">٪{percent(p.discount_percent)} تخفیف</span> : null}
            {p.stock_state === "low" && <span className="chip bg-sun-500 text-night-900">موجودی محدود</span>}
          </div>
          {!p.available && (
            <div className="absolute inset-0 grid place-items-center bg-night-900/55 backdrop-blur-[2px]">
              <span className="chip bg-surface text-ink-700">ناموجود</span>
            </div>
          )}
        </div>
        <div className="flex flex-1 flex-col px-1.5 pb-1 pt-3.5 sm:px-2.5">
          {p.category && <span className="mb-1 text-xs font-bold text-brand-600">{p.category.name}</span>}
          <h3 className="line-clamp-2 min-h-[2.9rem] text-sm font-extrabold leading-6 text-ink-900 sm:text-[15px]">{p.title}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <RatingBadge rating={p.rating} count={p.review_count} />
            {p.delivery_time && <span className="text-xs text-ink-400">تحویل: {p.delivery_time}</span>}
          </div>
        </div>
        <div className="stub mx-1.5 mt-2 sm:mx-2.5" />
        <div className="flex items-end justify-between gap-2 px-1.5 pb-2 pt-3 sm:px-2.5">
          {p.price ? (
            <div className="flex flex-col leading-tight">
              {p.compare_at_price && <span className="text-xs text-ink-400 line-through">{toman(p.compare_at_price, false)}</span>}
              <span className="text-[15px] font-black sm:text-[17px]">{p.has_variants && <span className="ml-1 text-xs font-medium text-ink-400">از</span>}{toman(p.price, false)}
                <span className="mr-1 text-xs font-medium text-ink-500">تومان</span></span>
            </div>
          ) : (
            <span className="text-sm text-ink-400">قیمت نامشخص</span>
          )}
          <span className="clay-icon h-10 w-10 max-sm:hidden bg-gradient-to-b from-brand-400 to-brand-solid text-white transition duration-300 group-hover:-translate-x-1 group-hover:scale-110" aria-hidden="true">
            <Icon name="chevron" className="h-4 w-4" />
          </span>
        </div>
      </Link>
    </Tilt>
  );
}

export function ProductGrid({ items, cascade = false }: { items: P[]; cascade?: boolean }) {
  // cascade: animate on mount (client listings that swap content on every filter/sort change)
  if (cascade) {
    return (
      <div className="stagger grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
        {items.map((p, i) => (
          <div key={p.id} className="h-full" style={{ "--i": Math.min(i, 11) } as CSSProperties}><ProductCard p={p} /></div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
      {items.map((p, i) => <Reveal key={p.id} className="h-full" delay={(i % 4) * 80}><ProductCard p={p} /></Reveal>)}
    </div>
  );
}
