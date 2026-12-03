"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { track } from "@/lib/track";
import { api } from "@/lib/api";
import { COMPARE_KEY, COMPARE_MAX, pushRecent, toggleCompare, useLocalIds } from "@/lib/local";
import type { ProductMe } from "@/lib/types";
import { faDigits } from "@/lib/format";
import { Icon } from "./Icon";
import { useSession, useToast } from "./providers";
import { Spinner } from "./ui";

/** Wishlist ♥, compare ⇄, share and the "notify me when back in stock" button for the product page. */
export function ProductActions({ id, slug, title, available }: { id: number; slug: string; title: string; available: boolean }) {
  const { user } = useSession();
  const toast = useToast();
  const pathname = usePathname() || "/";
  const [me, setMe] = useState<ProductMe | null>(null);
  const [busy, setBusy] = useState<"wish" | "alert" | null>(null);
  const { ids: compareIds } = useLocalIds(COMPARE_KEY);
  const inCompare = compareIds.includes(id);

  useEffect(() => { pushRecent(id); track({ type: "product_view", id }); }, [id]);
  useEffect(() => {
    if (!user) { setMe(null); return; }
    api<ProductMe>(`/products/${encodeURIComponent(slug)}/me`).then(setMe).catch(() => setMe(null));
  }, [user, slug]);

  const loginHref = `/login?next=${encodeURIComponent(pathname)}`;

  const toggleWish = async () => {
    if (!me) return;
    setBusy("wish");
    try {
      if (me.wishlisted) await api(`/wishlist/${id}`, { method: "DELETE" });
      else await api("/wishlist", { body: { product_id: id } });
      setMe({ ...me, wishlisted: !me.wishlisted });
      toast("success", me.wishlisted ? "از علاقه‌مندی‌ها حذف شد." : "به علاقه‌مندی‌ها اضافه شد.");
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const toggleAlert = async () => {
    if (!me) return;
    setBusy("alert");
    try {
      if (me.stock_alert) await api(`/stock-alerts/${id}`, { method: "DELETE" });
      else await api("/stock-alerts", { body: { product_id: id } });
      setMe({ ...me, stock_alert: !me.stock_alert });
      toast("success", me.stock_alert ? "اطلاع‌رسانی لغو شد." : "به‌محض موجود شدن، از طریق اعلان‌ها و ربات‌ها خبرتان می‌کنیم.");
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const onCompare = () => {
    const r = toggleCompare(id);
    if (r === "full") toast("info", `حداکثر ${faDigits(COMPARE_MAX)} محصول را می‌توانید هم‌زمان مقایسه کنید.`);
    else toast("success", r === "added" ? "به فهرست مقایسه اضافه شد." : "از فهرست مقایسه حذف شد.");
  };

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title, url });
      else { await navigator.clipboard.writeText(url); toast("success", "پیوند محصول کپی شد."); }
    } catch { /* user cancelled */ }
  };

  const pill = "btn-outline h-11 gap-2 px-4 text-sm";
  return (
    <div className="mt-4 space-y-3">
      {!available && (
        user ? (
          <button onClick={toggleAlert} disabled={!me || busy === "alert"}
            className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-bold transition ${me?.stock_alert ? "bg-mint-100 text-mint-600" : "bg-gradient-to-b from-sun-400 to-sun-500 text-ink-900 shadow-[0_10px_16px_-8px_rgb(230_160_0/0.7),inset_0_2px_3px_rgb(255_255_255/0.5)] hover:-translate-y-0.5"}`}>
            {busy === "alert" ? <Spinner className="h-4 w-4" /> : <Icon name="bell" className="h-5 w-5" />}
            {me?.stock_alert ? "منتظر موجودی هستید — لغو اطلاع‌رسانی" : "موجود شد خبرم کن"}
          </button>
        ) : (
          <Link href={loginHref} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-sun-100 px-4 py-3.5 text-sm font-bold text-sun-700 transition hover:bg-sun-400/40">
            <Icon name="bell" className="h-5 w-5" /> برای «موجود شد خبرم کن» وارد شوید
          </Link>
        )
      )}
      <div className="flex flex-wrap gap-2">
        {user ? (
          <button onClick={toggleWish} disabled={!me || busy === "wish"} aria-pressed={!!me?.wishlisted} className={`${pill} ${me?.wishlisted ? "!text-danger-600" : ""}`}>
            {busy === "wish" ? <Spinner className="h-4 w-4" /> : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill={me?.wishlisted ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8Z" /></svg>
            )}
            {me?.wishlisted ? "در علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی"}
          </button>
        ) : (
          <Link href={loginHref} className={pill}><Icon name="heart" className="h-5 w-5" /> علاقه‌مندی</Link>
        )}
        <button onClick={onCompare} aria-pressed={inCompare} className={`${pill} ${inCompare ? "!bg-brand-50 !text-brand-700" : ""}`}>
          <Icon name="compare" className="h-5 w-5" /> {inCompare ? "در فهرست مقایسه" : "مقایسه"}
        </button>
        {compareIds.length > 0 && (
          <Link href="/compare" className={`${pill} !text-brand-700`}>مشاهدهٔ مقایسه ({faDigits(compareIds.length)})</Link>
        )}
        <button onClick={share} className={pill} aria-label="اشتراک‌گذاری"><Icon name="share" className="h-5 w-5" /> اشتراک</button>
      </div>
    </div>
  );
}
