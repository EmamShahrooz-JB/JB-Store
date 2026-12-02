"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import type { ProductCard } from "@/lib/types";
import { Icon } from "./Icon";
import { useSession, useToast } from "./providers";
import { Spinner } from "./ui";

/** One-tap add for simple products; products that need a plan/region choice or customer input go to their page. */
export function AddToCartMini({ product: p }: { product: ProductCard & { required_fields?: unknown[] } }) {
  const { user, refreshCart } = useSession();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname() || "/";
  const [busy, setBusy] = useState(false);
  if (!p.available) return <span className="chip bg-ink-100 text-ink-500">ناموجود</span>;
  const needsChoice = p.has_variants || p.needs_input || (Array.isArray(p.required_fields) && p.required_fields.length > 0);
  if (needsChoice) return <Link href={`/product/${p.slug}`} className="btn-outline h-10 px-3 text-xs">انتخاب و خرید</Link>;
  const add = async () => {
    if (!user) { router.push(`/login?next=${encodeURIComponent(pathname)}`); return; }
    setBusy(true);
    try {
      await api("/cart/items", { body: { product_id: p.id, quantity: 1 } });
      await refreshCart();
      toast("success", "به سبد خرید اضافه شد.");
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button onClick={add} disabled={busy} className="btn-primary h-10 px-3 text-xs">
      {busy ? <Spinner className="h-4 w-4" /> : <><Icon name="cart" className="h-4 w-4" /> افزودن به سبد</>}
    </button>
  );
}
