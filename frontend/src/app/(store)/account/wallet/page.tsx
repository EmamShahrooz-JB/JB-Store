"use client";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/providers";
import { EmptyState, ErrorBox, Pagination, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, groupDigits, toLatinDigits, toman } from "@/lib/format";
import type { WalletTx } from "@/lib/types";
import { useApi } from "@/lib/useApi";

const PRESETS = ["100000", "250000", "500000", "1000000"];

export default function WalletPage() {
  const toast = useToast();
  const wallet = useApi<{ balance: string; is_frozen: boolean }>("/wallet");
  const gateways = useApi<{ code: string; title: string; enabled: boolean }[]>("/payments/gateways");
  const [page, setPage] = useState(1);
  const txs = useApi<WalletTx[]>(`/wallet/transactions?page=${page}&page_size=15`);
  const [amount, setAmount] = useState("");
  const [gift, setGift] = useState("");
  const [busy, setBusy] = useState<"topup" | "gift" | null>(null);
  const gatewayOn = gateways.data?.some((g) => g.enabled);
  const amountDigits = toLatinDigits(amount).replace(/\D/g, "");

  const topup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("topup");
    try {
      const r = await api<{ redirect_url: string }>("/wallet/topup", { body: { amount: amountDigits, gateway: "zarinpal" } });
      window.location.href = r.redirect_url;
    } catch (err) {
      toast("error", (err as Error).message);
      setBusy(null);
    }
  };
  const redeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("gift");
    try {
      const r = await api<{ amount: string }>("/wallet/redeem-giftcard", { body: { code: gift.trim() } });
      toast("success", `${toman(r.amount)} به کیف پول اضافه شد.`);
      setGift("");
      wallet.reload();
      txs.reload();
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black">کیف پول</h1>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="on-dark relative overflow-hidden rounded-[var(--radius-card)] bg-night-900 p-6 text-white shadow-[var(--shadow-lift)]">
          <svg viewBox="0 0 300 200" className="absolute inset-0 h-full w-full" preserveAspectRatio="none" aria-hidden="true">
            <circle cx="20" cy="10" r="120" fill="#7c5cff" opacity=".6" /><circle cx="290" cy="210" r="70" fill="#ff6fb1" opacity=".4" />
          </svg>
          <div className="relative">
            <div className="text-sm text-ink-300">موجودی قابل استفاده</div>
            <div className="mt-3 text-3xl font-black">{wallet.data ? toman(wallet.data.balance) : <Spinner />}</div>
            {wallet.data?.is_frozen && <div className="mt-3 chip bg-danger-solid text-white">کیف پول مسدود است</div>}
            <div className="mt-8 text-xs text-ink-300">قابل استفاده برای خرید در وب‌سایت، تلگرام و بله</div>
          </div>
        </div>
        <div className="card p-5">
          <h2 className="mb-3 font-bold">افزایش موجودی</h2>
          {gatewayOn === false ? (
            <p className="rounded-xl bg-ink-50 p-4 text-sm leading-7 text-ink-500">درگاه پرداخت در حال حاضر غیرفعال است. می‌توانید با گیفت‌کارت کیف پول خود را شارژ کنید.</p>
          ) : (
            <form onSubmit={topup}>
              <div className="mb-3 flex flex-wrap gap-2">
                {PRESETS.map((p) => (
                  <button type="button" key={p} onClick={() => setAmount(p)}
                    className={`rounded-xl px-3 py-2 text-sm ring-1 ${amountDigits === p ? "bg-brand-50 font-bold text-brand-700 ring-brand-500" : "ring-ink-200 hover:ring-ink-300"}`}>{groupDigits(p)}</button>
                ))}
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input className="input pl-14 text-left ltr" inputMode="numeric" placeholder="مبلغ دلخواه" value={amountDigits ? groupDigits(amountDigits) : ""}
                    onChange={(e) => setAmount(toLatinDigits(e.target.value).replace(/\D/g, "").slice(0, 10))} aria-label="مبلغ به تومان" />
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-ink-400">تومان</span>
                </div>
                <button className="btn-primary shrink-0" disabled={!amountDigits || busy !== null}>{busy === "topup" ? <Spinner /> : "پرداخت"}</button>
              </div>
            </form>
          )}
          <form onSubmit={redeem} className="mt-5 border-t border-ink-100 pt-5">
            <label htmlFor="gift-code" className="label flex items-center gap-2"><Icon name="gift" className="h-4 w-4 text-sun-500" /> شارژ با گیفت‌کارت</label>
            <div className="flex gap-2">
              <input id="gift-code" className="input ltr uppercase tracking-wider" value={gift} onChange={(e) => setGift(e.target.value)} placeholder="XXXX-XXXX-XXXX" maxLength={40} />
              <button className="btn-dark shrink-0" disabled={!gift.trim() || busy !== null}>{busy === "gift" ? <Spinner /> : "ثبت"}</button>
            </div>
          </form>
        </div>
      </div>
      <div className="card overflow-hidden">
        <h2 className="border-b border-ink-100 px-5 py-4 font-bold">تراکنش‌ها</h2>
        {txs.error ? <div className="p-5"><ErrorBox text={txs.error} onRetry={txs.reload} /></div>
          : !txs.data ? <div className="h-48 animate-pulse bg-ink-50" />
          : txs.data.length === 0 ? <div className="p-5"><EmptyState icon="wallet" title="هنوز تراکنشی ندارید" /></div>
          : (
            <ul className="divide-y divide-ink-100">
              {txs.data.map((t) => (
                <li key={t.id} className="flex items-center gap-4 px-5 py-4">
                  <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${t.direction === "credit" ? "bg-brand-50 text-brand-600" : "bg-danger-50 text-danger-600"}`}>
                    <Icon name={t.direction === "credit" ? "plus" : "minus"} className="h-4 w-4" strokeWidth={2.4} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{t.type_label}</div>
                    <div className="truncate text-xs text-ink-400">{t.description || ""} · {faDateTime(t.created_at)}</div>
                  </div>
                  <div className="text-left">
                    <div className={`ltr font-bold ${t.direction === "credit" ? "text-brand-700" : "text-danger-600"}`}>{t.direction === "credit" ? "+" : "−"}{toman(t.amount, false)}</div>
                    <div className="text-xs text-ink-400">مانده: {toman(t.balance_after, false)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
      </div>
      {txs.meta && <Pagination page={page} pages={txs.meta.pages} onChange={setPage} />}
    </div>
  );
}
