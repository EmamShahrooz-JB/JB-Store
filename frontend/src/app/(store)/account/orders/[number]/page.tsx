"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/providers";
import { RefundRequestBox } from "@/components/RefundRequestBox";
import { CopyButton, ErrorBox, PageLoader, StatusBadge, ConfirmDialog } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, toman } from "@/lib/format";
import type { Order } from "@/lib/types";

const FLOW = ["pending_payment", "paid", "processing", "completed"];
const LIVE = ["paid", "processing", "submitted_to_provider", "refund_pending"];

function Detail() {
  const { number } = useParams<{ number: string }>();
  const sp = useSearchParams();
  const toast = useToast();
  const [o, setO] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = async () => {
    try { setO(await api<Order>(`/orders/${number}`)); } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { load(); }, [number]);
  // While fulfillment is running, refresh periodically.
  useEffect(() => {
    if (!o || !LIVE.includes(o.status)) return;
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [o?.status]);

  const [askCancel, setAskCancel] = useState(false);
  const cancel = async () => {
    setCancelling(true);
    try { setO({ ...(await api<Order>(`/orders/${number}/cancel`, { method: "POST" })), timeline: o?.timeline }); load(); toast("success", "سفارش لغو شد."); setAskCancel(false); }
    catch (e) { toast("error", (e as Error).message); }
    finally { setCancelling(false); }
  };

  if (error) return <ErrorBox text={error} onRetry={load} />;
  if (!o) return <PageLoader />;
  const reached = new Set((o.timeline || []).map((t) => t.status));
  const failedPath = ["failed", "cancelled", "refund_pending", "refunded"].includes(o.status);

  return (
    <div className="space-y-5">
      {sp.get("paid") && o.status !== "pending_payment" && (
        <div className="flex items-center gap-3 rounded-2xl bg-brand-solid p-4 text-white"><Icon name="check" /> پرداخت با موفقیت انجام شد؛ سفارش شما در حال آماده‌سازی است.</div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/account/orders" className="btn-ghost h-9 w-9 px-0" aria-label="بازگشت"><Icon name="chevron" className="h-5 w-5 rotate-180" /></Link>
        <h1 className="ltr text-xl font-black">{o.number}</h1>
        <StatusBadge status={o.status} label={o.status_label} />
        <span className="mr-auto text-sm text-ink-400">{faDateTime(o.created_at)}</span>
      </div>

      {o.status === "pending_payment" && (
        <div className="card flex flex-wrap items-center gap-4 border-sun-500/40 bg-sun-100/40 p-5">
          <Icon name="clock" className="h-6 w-6 text-sun-600" />
          <div className="flex-1 text-sm">این سفارش هنوز پرداخت نشده است.{o.expires_at && <> مهلت پرداخت: <b>{faDateTime(o.expires_at)}</b></>}</div>
          <button className="btn-ghost text-danger-600" onClick={() => setAskCancel(true)} disabled={cancelling}>لغو سفارش</button>
          <ConfirmDialog open={askCancel} danger busy={cancelling} title="لغو سفارش" confirmLabel="بله، لغو شود" cancelLabel="منصرف شدم"
            text={<>سفارش <b className="ltr">{o.number}</b> لغو می‌شود و دیگر قابل پرداخت نخواهد بود. ادامه می‌دهید؟</>}
            onConfirm={cancel} onCancel={() => setAskCancel(false)} />
          <Link href={`/checkout/${o.number}`} className="btn-primary">پرداخت {toman(o.total)}</Link>
        </div>
      )}

      {!failedPath && (
        <div className="card p-5">
          <ol className="grid grid-cols-4 gap-2">
            {FLOW.map((s, i) => {
              const done = reached.has(s) || (s === "processing" && reached.has("submitted_to_provider")) || o.status === "completed";
              const labels = ["ثبت سفارش", "پرداخت", "در حال انجام", "تحویل"];
              return (
                <li key={s} className="flex flex-col items-center gap-2 text-center">
                  <span className={`grid h-9 w-9 place-items-center rounded-full text-sm font-bold ${done ? "bg-brand-solid text-white" : "bg-ink-100 text-ink-400"}`}>
                    {done ? <Icon name="check" className="h-4 w-4" strokeWidth={2.6} /> : faDigits(i + 1)}
                  </span>
                  <span className={`text-xs ${done ? "font-semibold text-ink-800" : "text-ink-400"}`}>{labels[i]}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <div className="card overflow-hidden">
        <h2 className="border-b border-ink-100 px-5 py-4 font-bold">اقلام و تحویل</h2>
        <ul className="divide-y divide-ink-100">
          {o.items?.map((i) => (
            <li key={i.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-bold">{i.title}</div>
                  <div className="mt-1 text-sm text-ink-500">{faDigits(i.quantity)} × {toman(i.unit_price)}</div>
                  {i.customer_input && Object.entries(i.customer_input).map(([k, v]) => <div key={k} className="mt-1 text-xs text-ink-400">{k}: <span className="ltr">{v}</span></div>)}
                </div>
                <span className="font-bold">{toman(i.line_total)}</span>
              </div>
              {i.delivery && (
                <div className="mt-4 rounded-2xl border border-brand-500/30 bg-brand-50 p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm font-bold text-brand-800"><Icon name="gift" className="h-4 w-4" /> اطلاعات تحویل</span>
                    <CopyButton text={i.delivery} />
                  </div>
                  <pre className="ltr whitespace-pre-wrap break-all rounded-xl bg-surface p-3 font-mono text-sm text-ink-900">{i.delivery}</pre>
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="stub mx-5" />
        <dl className="space-y-2 p-5 text-sm">
          <div className="flex justify-between"><dt className="text-ink-500">جمع</dt><dd>{toman(o.subtotal)}</dd></div>
          {o.discount_total !== "0" && <div className="flex justify-between text-danger-600"><dt>تخفیف</dt><dd>− {toman(o.discount_total)}</dd></div>}
          {o.loyalty_discount !== "0" && <div className="flex justify-between text-brand-700"><dt>امتیاز ({faDigits(o.loyalty_points_used)})</dt><dd>− {toman(o.loyalty_discount)}</dd></div>}
          <div className="flex justify-between pt-2 text-base font-black"><dt>مبلغ نهایی</dt><dd>{toman(o.total)}</dd></div>
        </dl>
      </div>

      {o.timeline && o.timeline.length > 0 && (
        <div className="card p-5">
          <h2 className="mb-4 font-bold">تاریخچه وضعیت</h2>
          <ol className="relative mr-2 border-r-2 border-dashed border-ink-200">
            {o.timeline.map((t, i) => (
              <li key={i} className="relative mb-4 pr-5 last:mb-0">
                <span className="absolute -right-[7px] top-1.5 h-3 w-3 rounded-full bg-brand-500 ring-4 ring-surface" />
                <div className="text-sm font-semibold">{t.label}</div>
                <div className="text-xs text-ink-400">{faDateTime(t.at)}</div>
              </li>
            ))}
          </ol>
        </div>
      )}
      <RefundRequestBox orderNumber={o.number} orderStatus={o.status} />
      <div className="flex justify-center">
        <Link href={`/account/tickets/new?order=${o.number}`} className="btn-outline"><Icon name="ticket" className="h-4 w-4" /> مشکلی در این سفارش دارید؟</Link>
      </div>
    </div>
  );
}

export default function OrderDetailPage() {
  return <Suspense fallback={<PageLoader />}><Detail /></Suspense>;
}
