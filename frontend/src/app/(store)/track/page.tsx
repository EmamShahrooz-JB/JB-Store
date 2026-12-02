"use client";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, toLatinDigits } from "@/lib/format";

type Track = { number: string; status: string; status_label: string; created_at: string; completed_at: string | null };

export default function TrackPage() {
  const [number, setNumber] = useState("");
  const [tail, setTail] = useState("");
  const [res, setRes] = useState<Track | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setRes(null);
    try {
      const qs = new URLSearchParams({ number: toLatinDigits(number).trim(), phone_tail: toLatinDigits(tail).trim() });
      setRes(await api<Track>(`/orders/track?${qs}`));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <div className="mb-8 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600"><Icon name="truck" className="h-7 w-7" /></span>
        <h1 className="mt-4 text-2xl font-black">پیگیری سفارش</h1>
        <p className="mt-2 text-sm text-ink-500">شماره سفارش و ۴ رقم آخر موبایل ثبت‌شده را وارد کنید.</p>
      </div>
      <form onSubmit={submit} className="card space-y-4 p-6">
        <div>
          <label className="label" htmlFor="num">شماره سفارش</label>
          <input id="num" className="input ltr text-center tracking-wider" placeholder="JB-2612..." value={number} onChange={(e) => setNumber(e.target.value)} maxLength={24} required />
        </div>
        <div>
          <label className="label" htmlFor="tail">۴ رقم آخر موبایل</label>
          <input id="tail" className="input ltr text-center tracking-[0.5em]" inputMode="numeric" maxLength={4} value={tail} onChange={(e) => setTail(e.target.value)} required />
        </div>
        <button className="btn-primary h-12 w-full" disabled={busy || !number || toLatinDigits(tail).length !== 4}>{busy ? <Spinner /> : "پیگیری"}</button>
        {error && <p className="rounded-xl bg-danger-50 p-3 text-center text-sm text-danger-600">{error}</p>}
      </form>
      {res && (
        <div className="card animate-rise mt-4 p-6">
          <div className="flex items-center justify-between">
            <span className="ltr font-bold">{res.number}</span>
            <StatusBadge status={res.status} label={res.status_label} />
          </div>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink-500">تاریخ ثبت</dt><dd>{faDateTime(res.created_at)}</dd></div>
            {res.completed_at && <div className="flex justify-between"><dt className="text-ink-500">تاریخ تکمیل</dt><dd>{faDateTime(res.completed_at)}</dd></div>}
          </dl>
          <p className="mt-4 text-xs text-ink-400">برای مشاهده جزئیات و کد تحویل، وارد حساب کاربری شوید.</p>
        </div>
      )}
    </div>
  );
}
