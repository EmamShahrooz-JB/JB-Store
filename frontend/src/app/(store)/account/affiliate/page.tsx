"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/providers";
import { CopyButton, ErrorBox, PageLoader, Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { faDate, faDigits, percent, toLatinDigits, toman } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Aff = {
  joined: boolean; code?: string; commission_percent?: string; clicks?: number;
  stats?: { orders: number; approved: string; paid: string; pending_payout: string; paid_out: string; available: string };
  commissions?: { amount: string; status: string; created_at: string }[];
  payouts?: { amount: string; status: string; iban: string; created_at: string }[];
};
const PAYOUT_FA: Record<string, string> = { requested: "در انتظار بررسی", approved: "تأییدشده", paid: "پرداخت‌شده", rejected: "ردشده" };
const COMM_FA: Record<string, string> = { pending: "در انتظار", approved: "تأییدشده", paid: "تسویه‌شده", reversed: "برگشتی" };

export default function AffiliatePage() {
  const toast = useToast();
  const { data: a, error, reload } = useApi<Aff>("/affiliate");
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("");
  const [iban, setIban] = useState("");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const join = async () => {
    setBusy(true);
    try { await api("/affiliate/join", { method: "POST" }); reload(); } catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
  };
  const payout = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/affiliate/payouts", { body: { amount: toLatinDigits(amount).replace(/\D/g, ""), iban: toLatinDigits(iban).replace(/\s/g, "").toUpperCase() } });
      toast("success", "درخواست تسویه ثبت شد.");
      setAmount("");
      reload();
    } catch (err) { toast("error", (err as Error).message); } finally { setBusy(false); }
  };

  if (error) return <ErrorBox text={error} onRetry={reload} />;
  if (!a) return <PageLoader />;
  if (!a.joined) {
    return (
      <div className="card flex flex-col items-center p-10 text-center">
        <span className="grid h-16 w-16 place-items-center rounded-2xl bg-sun-100 text-sun-600"><Icon name="share" className="h-8 w-8" /></span>
        <h1 className="mt-4 text-2xl font-black">همکاری در فروش</h1>
        <p className="mt-3 max-w-md leading-8 text-ink-500">لینک اختصاصی خود را با دوستانتان به اشتراک بگذارید و از هر خرید تکمیل‌شدهٔ آن‌ها کمیسیون بگیرید.</p>
        <button onClick={join} className="btn-primary mt-6 h-12 px-8" disabled={busy}>{busy ? <Spinner /> : "عضویت در برنامه"}</button>
      </div>
    );
  }
  const link = `${origin}/?ref=${a.code}`;
  const s = a.stats!;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black">همکاری در فروش</h1>
      <div className="card p-5">
        <div className="text-sm text-ink-500">لینک اختصاصی شما (کمیسیون {percent(a.commission_percent)}٪)</div>
        <div className="mt-2 flex items-center gap-2 rounded-xl bg-ink-50 p-2 pr-4">
          <span className="ltr flex-1 truncate text-sm font-semibold">{link}</span>
          <CopyButton text={link} />
        </div>
        <div className="mt-2 text-xs text-ink-400">کد معرف: <span className="ltr font-bold">{a.code}</span></div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["کلیک‌ها", faDigits(a.clicks)], ["سفارش‌ها", faDigits(s.orders)], ["قابل برداشت", toman(s.available)], ["تسویه‌شده", toman(s.paid_out)]].map(([k, v]) => (
          <div key={k} className="card p-4"><div className="text-xs text-ink-500">{k}</div><div className="mt-2 text-lg font-black">{v}</div></div>
        ))}
      </div>
      <form onSubmit={payout} className="card grid gap-3 p-5 md:grid-cols-[1fr_1.5fr_auto] md:items-end">
        <div><label htmlFor="payout-amount" className="label">مبلغ (تومان)</label><input id="payout-amount" className="input ltr" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} required /></div>
        <div><label htmlFor="payout-iban" className="label">شماره شبا</label><input id="payout-iban" className="input ltr" placeholder="IR000000000000000000000000" value={iban} onChange={(e) => setIban(e.target.value)} maxLength={34} required /></div>
        <button className="btn-dark" disabled={busy}>{busy ? <Spinner /> : "درخواست تسویه"}</button>
      </form>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card overflow-hidden">
          <h2 className="border-b border-ink-100 px-5 py-3.5 text-sm font-bold">کمیسیون‌ها</h2>
          {a.commissions?.length ? <ul className="divide-y divide-ink-100 text-sm">{a.commissions.map((c, i) => (
            <li key={i} className="flex items-center justify-between px-5 py-3"><span>{toman(c.amount)}</span><span className="text-xs text-ink-400">{faDate(c.created_at)}</span><StatusBadge status={c.status} label={COMM_FA[c.status]} /></li>
          ))}</ul> : <p className="p-5 text-center text-sm text-ink-400">هنوز کمیسیونی ندارید.</p>}
        </div>
        <div className="card overflow-hidden">
          <h2 className="border-b border-ink-100 px-5 py-3.5 text-sm font-bold">درخواست‌های تسویه</h2>
          {a.payouts?.length ? <ul className="divide-y divide-ink-100 text-sm">{a.payouts.map((p, i) => (
            <li key={i} className="flex items-center justify-between px-5 py-3"><span>{toman(p.amount)}</span><span className="ltr text-xs text-ink-400">{p.iban}</span><StatusBadge status={p.status === "paid" ? "paid_out" : p.status} label={PAYOUT_FA[p.status]} /></li>
          ))}</ul> : <p className="p-5 text-center text-sm text-ink-400">درخواستی ثبت نشده است.</p>}
        </div>
      </div>
    </div>
  );
}
