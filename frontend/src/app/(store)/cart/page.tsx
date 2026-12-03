"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { ProductImage } from "@/components/ProductImage";
import { RequireAuth } from "@/components/RequireAuth";
import { useSession, useToast } from "@/components/providers";
import { EmptyState, ErrorBox, PageLoader, Spinner } from "@/components/ui";
import { api, ApiError, newIdempotencyKey } from "@/lib/api";
import { faDigits, toman } from "@/lib/format";
import type { Cart, Order } from "@/lib/types";

function CartView() {
  const router = useRouter();
  const toast = useToast();
  const { refreshCart } = useSession();
  const [cart, setCart] = useState<Cart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyItem, setBusyItem] = useState<number | null>(null);
  const [coupon, setCoupon] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [usePoints, setUsePoints] = useState(false);
  const [note, setNote] = useState("");
  const [placing, setPlacing] = useState(false);
  const idemKey = useRef<string>(newIdempotencyKey()); // stable per checkout attempt -> double click safe

  const load = async () => {
    try {
      setError(null);
      setCart(await api<Cart>("/cart"));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => { load(); }, []);

  const mutate = async (fn: () => Promise<Cart>, itemId?: number) => {
    setBusyItem(itemId ?? -1);
    try {
      const c = await fn();
      setCart(c);
      idemKey.current = newIdempotencyKey(); // cart changed -> new checkout intent
      refreshCart();
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusyItem(null);
    }
  };

  const applyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coupon.trim()) return;
    setCouponBusy(true);
    try {
      setCart(await api<Cart>("/cart/coupon", { body: { code: coupon.trim() } }));
      setCoupon("");
      toast("success", "کد تخفیف اعمال شد.");
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setCouponBusy(false);
    }
  };

  const checkout = async () => {
    if (!cart) return;
    setPlacing(true);
    try {
      const order = await api<Order>("/orders", {
        body: { expected_total: cart.total, use_points: usePoints ? cart.loyalty.usable_points : 0, customer_note: note.trim() || null },
        headers: { "Idempotency-Key": idemKey.current },
      });
      refreshCart();
      router.push(`/checkout/${order.number}`);
    } catch (err) {
      const e = err as ApiError;
      toast("error", e.message);
      if (e.code === "price_changed" || e.code === "out_of_stock" || e.code === "cart_invalid") {
        idemKey.current = newIdempotencyKey();
        load();
      }
    } finally {
      setPlacing(false);
    }
  };

  if (error) return <div className="mx-auto max-w-3xl px-4 py-10"><ErrorBox text={error} onRetry={load} /></div>;
  if (!cart) return <PageLoader />;
  if (!cart.items.length) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="sr-only">سبد خرید</h1>
        <EmptyState icon="cart" title="سبد خرید شما خالی است" text="محصولات دلخواه خود را پیدا کنید و به سبد اضافه کنید."
          action={<Link href="/products" className="btn-primary">مشاهده محصولات</Link>} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-black">سبد خرید <span className="text-base font-medium text-ink-400">({faDigits(cart.count)} کالا)</span></h1>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-3">
          {cart.has_unavailable && <ErrorBox text="برخی اقلام سبد در حال حاضر قابل خرید نیستند. برای ادامه آن‌ها را حذف کنید." />}
          {cart.items.map((it) => (
            <div key={it.id} className={`card flex gap-4 p-4 ${!it.available ? "opacity-70" : ""}`}>
              <Link href={it.slug ? `/product/${it.slug}` : "#"} className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl">
                <ProductImage src={it.image_url} title={it.title} />
              </Link>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-start justify-between gap-3">
                  <Link href={it.slug ? `/product/${it.slug}` : "#"} className="line-clamp-2 font-bold leading-7 hover:text-brand-700">{it.title}</Link>
                  <button className="btn-ghost h-9 w-9 shrink-0 px-0 text-ink-400 hover:text-danger-600" aria-label="حذف"
                    disabled={busyItem === it.id} onClick={() => mutate(() => api<Cart>(`/cart/items/${it.id}`, { method: "DELETE" }), it.id)}>
                    <Icon name="trash" className="h-[18px] w-[18px]" />
                  </button>
                </div>
                {it.customer_input && Object.keys(it.customer_input).length > 0 && (
                  <div className="mt-1 text-xs text-ink-400">{Object.values(it.customer_input).filter(Boolean).join(" · ")}</div>
                )}
                {!it.available && <div className="mt-1 text-sm text-danger-600">{it.reason || "ناموجود"}</div>}
                <div className="mt-auto flex items-end justify-between gap-3 pt-3">
                  {it.allow_quantity && it.available ? (
                    <div className="flex items-center rounded-xl border border-ink-200">
                      <button className="grid h-9 w-9 place-items-center disabled:opacity-30" aria-label="کاهش" disabled={it.quantity <= 1 || busyItem === it.id}
                        onClick={() => mutate(() => api<Cart>(`/cart/items/${it.id}`, { method: "PATCH", body: { quantity: it.quantity - 1 } }), it.id)}>
                        <Icon name="minus" className="h-4 w-4" /></button>
                      <span className="w-8 text-center text-sm font-bold">{busyItem === it.id ? <Spinner className="h-3.5 w-3.5" /> : faDigits(it.quantity)}</span>
                      <button className="grid h-9 w-9 place-items-center disabled:opacity-30" aria-label="افزایش" disabled={it.quantity >= it.max_per_order || busyItem === it.id}
                        onClick={() => mutate(() => api<Cart>(`/cart/items/${it.id}`, { method: "PATCH", body: { quantity: it.quantity + 1 } }), it.id)}>
                        <Icon name="plus" className="h-4 w-4" /></button>
                    </div>
                  ) : <span className="text-sm text-ink-400">تعداد: {faDigits(it.quantity)}</span>}
                  <span className="font-extrabold">{toman(it.line_total)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <aside className="card sticky top-36 p-5">
          <h2 className="mb-4 font-bold">خلاصه سفارش</h2>
          {cart.coupon_code ? (
            <div className="mb-4 flex items-center justify-between rounded-xl bg-brand-50 px-3 py-2.5 text-sm">
              <span className="font-semibold text-brand-700">کد «<span className="ltr">{cart.coupon_code}</span>» اعمال شد</span>
              <button className="text-xs text-danger-600" onClick={() => mutate(() => api<Cart>("/cart/coupon", { method: "DELETE" }))}>حذف</button>
            </div>
          ) : (
            <form onSubmit={applyCoupon} className="mb-4 flex gap-2">
              <input className="input ltr" value={coupon} onChange={(e) => setCoupon(e.target.value)} placeholder="کد تخفیف" aria-label="کد تخفیف" />
              <button className="btn-outline shrink-0" disabled={couponBusy || !coupon.trim()}>{couponBusy ? <Spinner /> : "اعمال"}</button>
            </form>
          )}
          {cart.coupon_error && <p className="-mt-2 mb-3 text-xs text-danger-600">{cart.coupon_error}</p>}
          <dl className="space-y-2.5 text-sm">
            <div className="flex justify-between"><dt className="text-ink-500">جمع کالاها</dt><dd>{toman(cart.subtotal)}</dd></div>
            {cart.discount !== "0" && <div className="flex justify-between text-danger-600"><dt>تخفیف</dt><dd>− {toman(cart.discount)}</dd></div>}
            {usePoints && cart.loyalty.usable_points > 0 && (
              <div className="flex justify-between text-brand-700"><dt>امتیاز باشگاه</dt><dd>− {toman(cart.loyalty.usable_value)}</dd></div>
            )}
          </dl>
          {cart.loyalty.usable_points > 0 && (
            <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-xl border border-ink-100 p-3 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={usePoints} onChange={(e) => setUsePoints(e.target.checked)} />
              <span>استفاده از {faDigits(cart.loyalty.usable_points)} امتیاز <span className="text-ink-400">({toman(cart.loyalty.usable_value)})</span></span>
            </label>
          )}
          <textarea className="input mt-4 h-20 resize-none py-2.5" aria-label="توضیحات سفارش" maxLength={500} placeholder="توضیحات سفارش (اختیاری)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="stub -mx-5 my-5" />
          <div className="flex items-end justify-between">
            <span className="text-sm text-ink-500">مبلغ قابل پرداخت</span>
            <span className="text-xl font-black">{toman(cart.total)}</span>
          </div>
          {usePoints && cart.loyalty.usable_points > 0 && <p className="mt-1 text-left text-xs text-ink-400">کسر امتیاز در مرحله بعد اعمال می‌شود</p>}
          <button className="btn-primary mt-5 h-12 w-full text-base" disabled={placing || cart.has_unavailable} onClick={checkout}>
            {placing ? <Spinner /> : <>ثبت سفارش و پرداخت <Icon name="chevron" className="h-4 w-4" /></>}
          </button>
          <p className="mt-3 text-center text-xs text-ink-400">قیمت نهایی هنگام ثبت سفارش ثابت می‌شود.</p>
        </aside>
      </div>
    </div>
  );
}

export default function CartPage() {
  return <RequireAuth><CartView /></RequireAuth>;
}
