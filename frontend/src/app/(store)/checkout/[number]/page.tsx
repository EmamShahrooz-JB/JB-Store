"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { RequireAuth } from "@/components/RequireAuth";
import { useToast } from "@/components/providers";
import { ErrorBox, PageLoader, Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, toman } from "@/lib/format";
import type { Order } from "@/lib/types";

type Gateway = { code: string; title: string; enabled: boolean };

function Checkout() {
  const { number } = useParams<{ number: string }>();
  const router = useRouter();
  const toast = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [wallet, setWallet] = useState<{ balance: string; is_frozen: boolean } | null>(null);
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [method, setMethod] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  const load = async () => {
    try {
      const [o, w, g] = await Promise.all([api<Order>(`/orders/${number}`), api<{ balance: string; is_frozen: boolean }>("/wallet"), api<Gateway[]>("/payments/gateways")]);
      setOrder(o);
      setWallet(w);
      setGateways(g);
      const enoughWallet = BigInt(w.balance) >= BigInt(o.total) && !w.is_frozen;
      setMethod(enoughWallet ? "wallet" : g.find((x) => x.enabled)?.code || "");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => { load(); }, [number]);

  const pay = async () => {
    setPaying(true);
    try {
      const r = await api<{ method: string; redirect_url?: string; order?: Order }>(`/orders/${number}/pay`, { body: { method } });
      if (r.redirect_url) {
        window.location.href = r.redirect_url; // bank gateway
        return;
      }
      toast("success", "پرداخت با کیف پول انجام شد.");
      router.replace(`/account/orders/${number}?paid=1`);
    } catch (e) {
      toast("error", (e as Error).message);
      setPaying(false);
    }
  };

  if (error) return <div className="mx-auto max-w-3xl px-4 py-10"><ErrorBox text={error} onRetry={load} /></div>;
  if (!order || !wallet) return <PageLoader />;
  if (order.status !== "pending_payment") {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="mb-4 text-xl font-black">سفارش <bdi dir="ltr">{number}</bdi></h1>
        <StatusBadge status={order.status} label={order.status_label} />
        <p className="mt-4 text-ink-500">این سفارش در وضعیت پرداخت نیست.</p>
        <Link href={`/account/orders/${number}`} className="btn-primary mt-6">مشاهده سفارش</Link>
      </div>
    );
  }
  // Display comparison only (the server re-checks balance atomically).
  const walletEnough = BigInt(wallet.balance) >= BigInt(order.total);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="mb-6 flex items-center gap-3 text-sm text-ink-400">
        <span className="chip bg-brand-100 text-brand-700"><Icon name="check" className="h-3.5 w-3.5" /> سبد خرید</span>
        <span className="h-px w-8 bg-ink-200" />
        <span className="chip bg-inverse text-on-inverse">پرداخت</span>
        <span className="h-px w-8 bg-ink-200" />
        <span>تحویل</span>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
        <div className="card p-5 md:p-6">
          <h1 className="text-xl font-black">انتخاب روش پرداخت</h1>
          <p className="mt-1 text-sm text-ink-500">سفارش <span className="ltr font-bold text-ink-700">{order.number}</span>{order.expires_at && <> — مهلت پرداخت تا {faDateTime(order.expires_at)}</>}</p>
          <div className="mt-6 space-y-3">
            <label className={`flex cursor-pointer items-center gap-4 rounded-2xl border p-4 transition ${method === "wallet" ? "border-brand-500 bg-brand-50/50 ring-4 ring-brand-100" : "border-ink-200"} ${!walletEnough || wallet.is_frozen ? "opacity-60" : ""}`}>
              <input type="radio" name="m" className="h-4 w-4 accent-brand-600" checked={method === "wallet"} onChange={() => setMethod("wallet")} disabled={!walletEnough || wallet.is_frozen} />
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-inverse text-on-inverse"><Icon name="wallet" /></span>
              <span className="flex-1">
                <span className="block font-bold">کیف پول</span>
                <span className="text-sm text-ink-500">موجودی: {toman(wallet.balance)}</span>
              </span>
              {!walletEnough && <Link href="/account/wallet" className="text-xs font-semibold text-brand-600">شارژ کیف پول</Link>}
            </label>
            {gateways.map((g) => (
              <label key={g.code} className={`flex items-center gap-4 rounded-2xl border p-4 transition ${g.enabled ? "cursor-pointer" : "opacity-60"} ${method === g.code ? "border-brand-500 bg-brand-50/50 ring-4 ring-brand-100" : "border-ink-200"}`}>
                <input type="radio" name="m" className="h-4 w-4 accent-brand-600" checked={method === g.code} disabled={!g.enabled} onChange={() => setMethod(g.code)} />
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-sun-100 text-sun-600"><Icon name="shield" /></span>
                <span className="flex-1">
                  <span className="block font-bold">درگاه {g.title}</span>
                  <span className="text-sm text-ink-500">{g.enabled ? "پرداخت با کلیه کارت‌های عضو شتاب" : "در حال حاضر غیرفعال است"}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
        <aside className="card p-5">
          <h2 className="mb-3 font-bold">اقلام سفارش</h2>
          <ul className="space-y-2 text-sm">
            {order.items?.map((i) => (
              <li key={i.id} className="flex justify-between gap-3"><span className="text-ink-600">{i.title} {i.quantity > 1 && <>× {faDigits(i.quantity)}</>}</span><span className="shrink-0">{toman(i.line_total, false)}</span></li>
            ))}
          </ul>
          <div className="stub -mx-5 my-4" />
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink-500">جمع</dt><dd>{toman(order.subtotal)}</dd></div>
            {order.discount_total !== "0" && <div className="flex justify-between text-danger-600"><dt>تخفیف {order.coupon_code && <span className="ltr">({order.coupon_code})</span>}</dt><dd>− {toman(order.discount_total)}</dd></div>}
            {order.loyalty_discount !== "0" && <div className="flex justify-between text-brand-700"><dt>امتیاز</dt><dd>− {toman(order.loyalty_discount)}</dd></div>}
          </dl>
          <div className="mt-4 flex items-end justify-between"><span className="text-sm text-ink-500">مبلغ نهایی</span><span className="text-xl font-black">{toman(order.total)}</span></div>
          {!method && (
            <p className="mt-4 rounded-xl bg-sun-100 p-3 text-xs leading-6 text-ink-700">
              موجودی کیف پول کافی نیست و درگاه آنلاین فعال نیست. ابتدا <Link href="/account/wallet" className="font-bold text-brand-700">کیف پول را شارژ کنید</Link> (مثلاً با گیفت‌کارت).
            </p>
          )}
          <button className="btn-primary mt-5 h-12 w-full text-base" disabled={paying || !method} onClick={pay}>
            {paying ? <Spinner /> : <><Icon name="lock" className="h-4 w-4" /> پرداخت {toman(order.total)}</>}
          </button>
          <Link href={`/account/orders/${order.number}`} className="mt-3 block text-center text-xs text-ink-400 hover:text-ink-600">بعداً پرداخت می‌کنم</Link>
        </aside>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  return <RequireAuth><Checkout /></RequireAuth>;
}
