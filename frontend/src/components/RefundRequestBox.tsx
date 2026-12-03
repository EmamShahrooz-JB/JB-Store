"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { faDateTime } from "@/lib/format";
import { Icon } from "./Icon";
import { useToast } from "./providers";
import { Spinner } from "./ui";

export type RefundRequest = {
  number: string; order_number: string | null; order_total: string | null; order_status: string | null; reason: string; reason_label: string;
  description: string; status: "pending" | "approved" | "rejected" | "cancelled"; status_label: string; admin_note: string | null;
  created_at: string; resolved_at: string | null;
};
type Eligibility = { allowed: boolean; reason: string | null; reasons: Record<string, string>; last_request: RefundRequest | null };

export const REFUND_TONE: Record<string, string> = {
  pending: "bg-sun-100 text-sun-700", approved: "bg-mint-100 text-mint-600", rejected: "bg-danger-50 text-danger-600", cancelled: "bg-ink-100 text-ink-500",
};

/** Order-page box: shows the latest refund request or lets the customer file one (server decides eligibility). */
export function RefundRequestBox({ orderNumber, orderStatus }: { orderNumber: string; orderStatus: string }) {
  const toast = useToast();
  const [el, setEl] = useState<Eligibility | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<Eligibility>(`/orders/${encodeURIComponent(orderNumber)}/refund-eligibility`).then(setEl).catch(() => setEl(null));
  }, [orderNumber]);
  useEffect(load, [load, orderStatus]);
  if (!el) return null;
  const last = el.last_request;
  if (!el.allowed && !last) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason) { toast("error", "علت درخواست را انتخاب کنید."); return; }
    if (text.trim().length < 10) { toast("error", "لطفاً توضیح دهید (دست‌کم ۱۰ نویسه)."); return; }
    setBusy(true);
    try {
      await api("/refund-requests", { body: { order_number: orderNumber, reason, description: text.trim() } });
      toast("success", "درخواست بازپرداخت ثبت شد. نتیجه از طریق اعلان به شما خبر داده می‌شود.");
      setOpen(false); setText(""); setReason(""); load();
    } catch (err) { toast("error", (err as Error).message); } finally { setBusy(false); }
  };
  const cancel = async () => {
    if (!last) return;
    setBusy(true);
    try { await api(`/refund-requests/${last.number}/cancel`, { method: "POST" }); toast("success", "درخواست لغو شد."); load(); }
    catch (err) { toast("error", (err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="clay-icon h-10 w-10 shrink-0 bg-gradient-to-br from-sun-100 to-surface text-sun-600"><Icon name="refresh" className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">بازگشت وجه</h2>
          <p className="text-xs leading-6 text-ink-500">در صورت تأیید، کل مبلغ سفارش به کیف پول شما برمی‌گردد. <Link href="/returns" className="font-bold text-brand-600">قوانین بازگشت وجه</Link></p>
        </div>
        {el.allowed && !open && <button className="btn-outline h-10 text-sm" onClick={() => setOpen(true)}>درخواست بازپرداخت</button>}
      </div>
      {last && (
        <div className="mt-4 rounded-2xl bg-ink-50 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`chip ${REFUND_TONE[last.status]}`}>{last.status_label}</span>
            <span className="ltr text-xs text-ink-400">{last.number}</span>
            <span className="text-xs text-ink-400">· {faDateTime(last.created_at)}</span>
            {last.status === "pending" && <button className="btn-ghost mr-auto h-8 px-3 text-xs text-ink-500 hover:text-danger-600" disabled={busy} onClick={cancel}>انصراف از درخواست</button>}
          </div>
          <p className="mt-2 text-ink-600"><b>{last.reason_label}:</b> {last.description}</p>
          {last.admin_note && <p className="mt-2 rounded-xl bg-surface p-3 text-ink-600"><b>پاسخ فروشگاه:</b> {last.admin_note}</p>}
        </div>
      )}
      {!el.allowed && el.reason && last?.status !== "pending" && <p className="mt-3 text-xs text-ink-400">{el.reason}</p>}
      {open && (
        <form onSubmit={submit} className="mt-4 grid gap-3">
          <fieldset>
            <legend className="label">علت درخواست</legend>
            <div className="flex flex-wrap gap-2">
              {Object.entries(el.reasons).map(([k, l]) => (
                <label key={k} className={`chip cursor-pointer py-2 transition ${reason === k ? "bg-brand-solid text-white" : "bg-ink-50 text-ink-600 hover:bg-brand-50"}`}>
                  <input type="radio" name="reason" value={k} checked={reason === k} onChange={() => setReason(k)} className="sr-only" />{l}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label className="label" htmlFor="rr-desc">توضیحات</label>
            <textarea id="rr-desc" className="input min-h-28" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
              placeholder="مثلاً: کد تحویل‌شده هنگام فعال‌سازی خطای «کد قبلاً استفاده شده» می‌دهد." />
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy}>{busy ? <Spinner /> : "ثبت درخواست"}</button>
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>انصراف</button>
          </div>
        </form>
      )}
    </div>
  );
}
