"use client";
import { useState } from "react";
import { faDigits, percent } from "@/lib/format";
import { Reveal, Tilt } from "./motion";
import { ProductImage } from "./ProductImage";

type Img = { url: string | null; alt?: string | null };

/** Product hero image with selectable thumbnails (clay tilt card). */
export function ProductGallery({ images, title, discount }: { images: Img[]; title: string; discount?: number | string | null }) {
  const [active, setActive] = useState(0);
  return (
    <Reveal from="right">
      <div className="mx-auto w-full max-w-md lg:sticky lg:top-40 lg:max-w-none">
        <Tilt max={7}>
          <div className="card relative aspect-square overflow-hidden p-3">
            <div className="h-full w-full overflow-hidden rounded-[1.5rem] shadow-[0_12px_24px_-14px_rgb(82_48_214/0.6)]">
              <ProductImage src={images[active]?.url ?? null} title={title} />
            </div>
            {discount ? <span className="chip animate-pop absolute right-7 top-7 bg-danger-solid text-sm text-white">٪{percent(discount)} تخفیف</span> : null}
          </div>
        </Tilt>
        {images.length > 1 && (
          <div className="mt-4 grid grid-cols-5 gap-3">
            {images.slice(0, 5).map((g, i) => (
              <button key={i} type="button" onClick={() => setActive(i)} aria-label={`تصویر ${faDigits(i + 1)}`} aria-pressed={active === i}
                className={`aspect-square overflow-hidden rounded-2xl p-1 transition ${active === i ? "-translate-y-1 bg-brand-500 shadow-[var(--shadow-lift)]" : "card hover:-translate-y-1"}`}>
                <div className="h-full w-full overflow-hidden rounded-xl"><ProductImage src={g.url ?? null} title={g.alt || title} /></div>
              </button>
            ))}
          </div>
        )}
      </div>
    </Reveal>
  );
}
