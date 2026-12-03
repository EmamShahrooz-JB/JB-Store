"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { faDigits } from "@/lib/format";
import type { ProductDetail } from "@/lib/types";
import { Icon } from "./Icon";
import { useSession, useToast } from "./providers";
import { Price, Spinner } from "./ui";

export function AddToCart({ product: p }: { product: ProductDetail }) {
  const { user, refreshCart } = useSession();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const activeVariants = p.variants;
  const [variant, setVariant] = useState<number | null>(activeVariants.find((v) => v.available)?.id ?? null);
  const [qty, setQty] = useState(1);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const v = activeVariants.find((x) => x.id === variant);
  const price = v ? v.price : p.price;
  const compare = v ? v.compare_at_price : p.compare_at_price;
  const available = v ? v.available : p.available;
  const max = Math.max(1, p.max_per_order || 1);

  const add = async (goToCart: boolean) => {
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(pathname)}`);
      return;
    }
    for (const f of p.required_fields) {
      const val = (fields[f.key] || "").trim();
      if (f.required !== false && !val) { setFieldError(`«${f.label}» را وارد کنید.`); return; }
      if (val && f.pattern && !new RegExp(`^(?:${f.pattern})$`).test(val)) { setFieldError(`«${f.label}» معتبر نیست.`); return; }
    }
    setFieldError(null);
    setBusy(true);
    try {
      await api("/cart/items", {
        body: { product_id: p.id, variant_id: variant, quantity: qty, customer_input: p.required_fields.length ? fields : null },
      });
      await refreshCart();
      setAdded(true);
      if (goToCart) router.push("/cart");
      else toast("success", "به سبد خرید اضافه شد.");
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card mt-6 p-5 md:p-6">
      {activeVariants.length > 0 && (
        <fieldset className="mb-5">
          <legend className="label">انتخاب نوع</legend>
          <div className="flex flex-wrap gap-2">
            {activeVariants.map((x) => (
              <button key={x.id} type="button" disabled={!x.available} onClick={() => setVariant(x.id)}
                className={`rounded-2xl px-4 py-2.5 text-sm transition-all duration-300 disabled:cursor-not-allowed disabled:opacity-40 ${
                  variant === x.id ? "-translate-y-0.5 bg-gradient-to-b from-brand-400 to-brand-solid font-bold text-white shadow-[0_12px_18px_-8px_rgb(101_66_245/0.75),inset_0_2px_3px_rgb(255_255_255/0.45),inset_0_-4px_7px_rgb(44_26_122/0.35)]" : "clay-in font-semibold text-ink-700 hover:-translate-y-0.5 hover:bg-surface"
                }`}>
                {x.title}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {p.required_fields.length > 0 && (
        <div className="mb-5 space-y-3">
          {p.required_fields.map((f) => (
            <div key={f.key}>
              <label className="label" htmlFor={`f-${f.key}`}>{f.label}{f.required !== false && <span className="text-danger-600"> *</span>}</label>
              <input id={`f-${f.key}`} className="input" type={f.type === "email" ? "email" : "text"} placeholder={f.placeholder || ""}
                dir={f.type === "email" || f.type === "url" ? "ltr" : undefined}
                value={fields[f.key] || ""} onChange={(e) => setFields((s) => ({ ...s, [f.key]: e.target.value }))} />
            </div>
          ))}
          {fieldError && <p className="text-sm text-danger-600">{fieldError}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Price value={price} compare={compare} size="lg" />
        {p.allow_quantity && available && (
          <div className="clay-in flex items-center">
            <button className="grid h-11 w-11 place-items-center rounded-2xl text-ink-600 transition active:scale-90 hover:text-brand-600 disabled:opacity-30" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label="کاهش"><Icon name="minus" className="h-4 w-4" /></button>
            <span className="w-10 text-center font-bold">{faDigits(qty)}</span>
            <button className="grid h-11 w-11 place-items-center rounded-2xl text-ink-600 transition active:scale-90 hover:text-brand-600 disabled:opacity-30" onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={qty >= max} aria-label="افزایش"><Icon name="plus" className="h-4 w-4" /></button>
          </div>
        )}
      </div>
      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        <button className="btn-primary h-12 text-base" disabled={!available || busy || price === null} onClick={() => add(true)}>
          {busy ? <Spinner /> : <Icon name="bolt" />} {available ? "خرید" : "ناموجود"}
        </button>
        <button className="btn-outline h-12" disabled={!available || busy || price === null} onClick={() => add(false)}>
          <Icon name="cart" /> افزودن به سبد
        </button>
      </div>
      {added && <Link href="/cart" className="mt-3 block text-center text-sm font-semibold text-brand-600">مشاهده سبد خرید ←</Link>}
      {!user && <p className="mt-3 text-center text-xs text-ink-400">برای خرید ابتدا با شماره موبایل وارد شوید.</p>}
    </div>
  );
}
