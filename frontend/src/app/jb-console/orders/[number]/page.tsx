"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ConfirmAction, ErrorLine, Json, Loading, Modal, Money, PageHeader, Panel, useAction, useAdminData } from "@/components/admin/kit";
import { ACTOR_FA, CHANNEL_FA, ITEM_STATUS_FA, ORDER_STATUS_FA, PAY_METHOD_FA, PAY_STATUS_FA } from "@/components/admin/labels";
import { Icon } from "@/components/Icon";
import { CopyButton, Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, groupDigits, toman } from "@/lib/format";

type Item = {
  id: number; title: string; quantity: number; unit_price: string; line_total: string; status: string; delivered_at: string | null; delivery: string | null;
  customer_input: Record<string, string> | null; fulfillment_type: string; provider_external_id: string | null; provider_order_id: string | null;
  provider_status: string | null; provider_response: unknown; unit_cost: string | null; cost_currency: string | null; exchange_rate: string | null; last_error: string | null;
};
type Detail = {
  id: number; number: string; status: string; status_label: string; channel: string; subtotal: string; discount_total: string; loyalty_discount: string;
  loyalty_points_used: number; total: string; coupon_code: string | null; payment_method: string | null; created_at: string; paid_at: string | null;
  completed_at: string | null; customer_note: string | null; user: { id: number; phone: string | null; full_name: string | null };
  admin_note: string | null; last_error: string | null; fulfillment_attempts: number; cost_total_toman: string | null;
  exchange_rates_snapshot: Record<string, string> | null; allowed_transitions: string[]; items: Item[];
  events: { from: string | null; to: string | null; actor_type: string; actor_id: number | null; note: string | null; data: unknown; at: string }[];
  payments: { id: string; purpose: string; gateway: string; amount: string; status: string; ref_id: string | null; card_pan: string | null; created_at: string; failure_reason: string | null }[];
  refunds: { amount: string; method: string; status: string; reason: string | null; at: string }[];
};

// Mirrors backend ADMIN_ALLOWED: manual transitions an admin may perform; money-moving ones use dedicated actions.
const ADMIN_ALLOWED: Record<string, string[]> = {
  processing: ["failed"], submitted_to_provider: ["failed", "processing"], failed: ["processing"], pending_payment: ["cancelled"],
};
const REFUNDABLE = new Set(["paid", "processing", "submitted_to_provider", "failed", "completed"]);

export default function OrderDetailPage() {
  return <RequirePerm perm={["orders.view"]}><OrderDetail /></RequirePerm>;
}

function OrderDetail() {
  const { number } = useParams<{ number: string }>();
  const { href, can } = useAdmin();
  const { data: o, error, loading, reload } = useAdminData<Detail>(`/admin/orders/${encodeURIComponent(number)}`);
  const { run, busy } = useAction();
  const [dlg, setDlg] = useState<null | { kind: "status"; to: string } | { kind: "refund" } | { kind: "retry" } | { kind: "deliver"; item: Item }>(null);
  const [note, setNote] = useState<string | null>(null);

  if (loading && !o) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  if (!o) return null;

  const manage = can("orders.manage");
  const transitions = (ADMIN_ALLOWED[o.status] || []).filter((t) => o.allowed_transitions.includes(t));
  const profit = o.cost_total_toman !== null ? (BigInt(o.total) - BigInt(o.cost_total_toman)).toString() : null;
  const close = () => setDlg(null);
  const after = async (p: Promise<unknown> | undefined) => { if (await p) { close(); reload(); } };

  return (
    <>
      <PageHeader back={href("/orders")} title={`سفارش ${o.number}`}
        subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={o.status} label={o.status_label} />
          <span>{CHANNEL_FA[o.channel] || o.channel}</span>·<span>{faDateTime(o.created_at)}</span></span>}
        actions={manage && (
          <>
            {["failed", "processing", "submitted_to_provider"].includes(o.status) && (
              <button className="btn-outline h-10" onClick={() => setDlg({ kind: "retry" })}><Icon name="refresh" className="h-4 w-4" />تلاش مجدد ارسال</button>
            )}
            {transitions.map((t) => (
              <button key={t} className={t === "failed" || t === "cancelled" ? "btn-danger h-10" : "btn-outline h-10"} onClick={() => setDlg({ kind: "status", to: t })}>
                تغییر به «{ORDER_STATUS_FA[t]}»
              </button>
            ))}
            {can("finance.manage") && REFUNDABLE.has(o.status) && (
              <button className="btn-danger h-10" onClick={() => setDlg({ kind: "refund" })}><Icon name="wallet" className="h-4 w-4" />بازپرداخت به کیف پول</button>
            )}
          </>
        )} />

      {o.last_error && <div className="mb-5"><ErrorLine text={`آخرین خطا: ${o.last_error} (تلاش‌ها: ${faDigits(o.fulfillment_attempts)})`} /></div>}

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Panel title="اقلام سفارش" pad={false}>
            <ul className="divide-y divide-ink-100">
              {o.items.map((i) => <ItemRow key={i.id} item={i} canDeliver={manage && ["processing", "submitted_to_provider", "failed"].includes(o.status) && i.status !== "delivered"}
                onDeliver={() => setDlg({ kind: "deliver", item: i })} />)}
            </ul>
          </Panel>

          <Panel title="تاریخچه رویدادها">
            <ol className="relative space-y-4 border-r-2 border-ink-100 pr-5">
              {o.events.map((e, idx) => (
                <li key={idx} className="relative">
                  <span className="absolute -right-[27px] top-1 h-3 w-3 rounded-full border-2 border-surface bg-brand-500 ring-2 ring-brand-100" />
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {e.to ? <><b>{e.from ? `${ORDER_STATUS_FA[e.from] || e.from} ← ` : ""}{ORDER_STATUS_FA[e.to] || e.to}</b></> : <b>رویداد</b>}
                    <span className="chip bg-ink-100 text-ink-600">{ACTOR_FA[e.actor_type] || e.actor_type}{e.actor_id ? ` #${faDigits(e.actor_id)}` : ""}</span>
                    <span className="text-xs text-ink-400">{faDateTime(e.at)}</span>
                  </div>
                  {e.note && <p className="mt-1 text-sm text-ink-600">{e.note}</p>}
                </li>
              ))}
            </ol>
          </Panel>

          <Panel title="پرداخت‌ها و بازپرداخت‌ها" pad={false}>
            {!o.payments.length && !o.refunds.length ? <p className="p-5 text-sm text-ink-400">پرداختی ثبت نشده است.</p> : (
              <ul className="divide-y divide-ink-100 text-sm">
                {o.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <div><b>{PAY_METHOD_FA[p.gateway] || p.gateway}</b> <span className="text-xs text-ink-400">{faDateTime(p.created_at)}</span>
                      {p.ref_id && <div className="ltr text-xs text-ink-500">Ref: {p.ref_id} {p.card_pan && `· ${p.card_pan}`}</div>}
                      {p.failure_reason && <div className="text-xs text-danger-600">{p.failure_reason}</div>}</div>
                    <div className="flex items-center gap-2"><Money v={p.amount} /><StatusBadge status={p.status} label={PAY_STATUS_FA[p.status] || p.status} /></div>
                  </li>
                ))}
                {o.refunds.map((r, i) => (
                  <li key={"r" + i} className="flex flex-wrap items-center justify-between gap-2 bg-violet-50/40 px-5 py-3">
                    <div><b>بازپرداخت ({r.method === "wallet" ? "کیف پول" : r.method})</b> <span className="text-xs text-ink-400">{faDateTime(r.at)}</span>
                      {r.reason && <div className="text-xs text-ink-500">{r.reason}</div>}</div>
                    <div className="flex items-center gap-2"><Money v={r.amount} /><StatusBadge status={r.status} /></div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="مشتری">
            <div className="flex items-center justify-between">
              <div><div className="font-bold">{o.user.full_name || "بدون نام"}</div><div className="ltr text-right text-sm text-ink-500">{faDigits(o.user.phone || "")}</div></div>
              {can("users.view") && <Link className="btn-outline h-9 text-xs" href={href(`/users/${o.user.id}`)}>پروفایل</Link>}
            </div>
            {o.customer_note && <p className="mt-3 rounded-xl bg-ink-50 p-3 text-sm">یادداشت مشتری: {o.customer_note}</p>}
          </Panel>

          <Panel title="جزئیات مالی">
            <dl className="space-y-2 text-sm">
              <Row k="جمع اقلام" v={toman(o.subtotal)} />
              {o.discount_total !== "0" && <Row k={`تخفیف${o.coupon_code ? ` (${o.coupon_code})` : ""}`} v={"−" + toman(o.discount_total)} />}
              {o.loyalty_discount !== "0" && <Row k={`امتیاز (${faDigits(o.loyalty_points_used)})`} v={"−" + toman(o.loyalty_discount)} />}
              <Row k="مبلغ نهایی" v={<b>{toman(o.total)}</b>} />
              <hr className="border-ink-100" />
              <Row k="بهای تمام‌شده" v={o.cost_total_toman !== null ? toman(o.cost_total_toman) : "—"} />
              <Row k="سود ناخالص" v={profit !== null ? <span className={profit.startsWith("-") ? "text-danger-600" : "text-brand-700"}>{toman(profit)}</span> : "—"} />
              <Row k="روش پرداخت" v={o.payment_method ? PAY_METHOD_FA[o.payment_method] || o.payment_method : "—"} />
              <Row k="زمان پرداخت" v={faDateTime(o.paid_at)} />
              <Row k="زمان تکمیل" v={faDateTime(o.completed_at)} />
            </dl>
            {o.exchange_rates_snapshot && Object.keys(o.exchange_rates_snapshot).length > 0 && (
              <div className="mt-4 rounded-xl bg-ink-50 p-3 text-xs">
                <div className="mb-1 font-bold text-ink-700">نرخ ارز ثبت‌شده هنگام سفارش</div>
                {Object.entries(o.exchange_rates_snapshot).map(([c, r]) => <div key={c} className="flex justify-between"><span className="ltr">{c}</span><span>{groupDigits(String(r))} تومان</span></div>)}
              </div>
            )}
          </Panel>

          <Panel title="یادداشت داخلی" actions={manage && note === null && <button className="text-xs font-bold text-brand-700" onClick={() => setNote(o.admin_note || "")}>ویرایش</button>}>
            {note === null ? <p className="whitespace-pre-wrap text-sm text-ink-600">{o.admin_note || "یادداشتی ثبت نشده است."}</p> : (
              <div className="space-y-2">
                <textarea aria-label="یادداشت داخلی" className="input h-28 py-2" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
                <div className="flex gap-2">
                  <button className="btn-primary h-9" disabled={busy} onClick={async () => {
                    if (await run(() => api(`/admin/orders/${o.number}/note`, { body: { note } }), "یادداشت ذخیره شد.")) { setNote(null); reload(); }
                  }}>ذخیره</button>
                  <button className="btn-ghost h-9" onClick={() => setNote(null)}>انصراف</button>
                </div>
              </div>
            )}
          </Panel>
        </div>
      </div>

      <ConfirmAction open={dlg?.kind === "status"} onClose={close} busy={busy} reason danger={dlg?.kind === "status" && dlg.to !== "processing"}
        title={dlg?.kind === "status" ? `تغییر وضعیت به «${ORDER_STATUS_FA[dlg.to]}»` : ""}
        text={dlg?.kind === "status" && dlg.to === "processing" ? "سفارش دوباره در صف پردازش قرار می‌گیرد." : dlg?.kind === "status" && dlg.to === "cancelled" ? "سفارش پرداخت‌نشده لغو می‌شود و موجودی رزروشده آزاد خواهد شد." : "وضعیت سفارش تغییر می‌کند. برای بازگرداندن پول از «بازپرداخت» استفاده کنید."}
        confirmLabel="تأیید تغییر"
        onConfirm={(reason) => dlg?.kind === "status" && after(run(() => api(`/admin/orders/${o.number}/status`, { body: { status: dlg.to, note: reason } }), "وضعیت سفارش تغییر کرد."))} />

      <ConfirmAction open={dlg?.kind === "refund"} onClose={close} busy={busy} reason danger title="بازپرداخت کامل به کیف پول"
        text={<>مبلغ <b>{toman(o.total)}</b> به کیف پول مشتری بازگردانده و در دفتر کل ثبت می‌شود. این عملیات قابل برگشت نیست.</>}
        confirmLabel="تأیید بازپرداخت"
        onConfirm={(reason) => after(run(() => api(`/admin/orders/${o.number}/refund`, { body: { reason } }), "بازپرداخت انجام شد."))} />

      <ConfirmAction open={dlg?.kind === "retry"} onClose={close} busy={busy} title="تلاش مجدد ارسال به تأمین‌کننده"
        text="آیتم‌های ناموفق دوباره به صف پردازش ارسال می‌شوند. سیستم از ارسال تکراری آیتم‌هایی که قبلاً ثبت شده‌اند جلوگیری می‌کند."
        confirmLabel="ارسال مجدد"
        onConfirm={() => after(run(() => api(`/admin/orders/${o.number}/retry`, { method: "POST" }), "سفارش در صف پردازش قرار گرفت."))} />

      {dlg?.kind === "deliver" && <DeliverDialog item={dlg.item} busy={busy} onClose={close}
        onSubmit={(delivery) => after(run(() => api(`/admin/orders/${o.number}/deliver`, { body: { item_id: dlg.item.id, delivery } }), "آیتم تحویل شد و به مشتری اطلاع داده می‌شود."))} />}
    </>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3"><dt className="text-ink-500">{k}</dt><dd className="text-left">{v}</dd></div>;
}

function ItemRow({ item: i, canDeliver, onDeliver }: { item: Item; canDeliver: boolean; onDeliver: () => void }) {
  const [show, setShow] = useState(false);
  const [raw, setRaw] = useState(false);
  return (
    <li className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="font-bold">{i.title}</div>
          <div className="mt-1 text-xs text-ink-500">{faDigits(i.quantity)} × {toman(i.unit_price)} · {i.fulfillment_type === "provider" ? "تأمین‌کننده" : "تحویل دستی"}
            {i.unit_cost && <> · بها: <span className="ltr">{groupDigits(i.unit_cost)} {i.cost_currency}</span>{i.exchange_rate && <> × {groupDigits(i.exchange_rate)}</>}</>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Money v={i.line_total} />
          <StatusBadge status={i.status === "delivered" ? "completed" : i.status} label={ITEM_STATUS_FA[i.status] || i.status} />
        </div>
      </div>
      {i.customer_input && Object.keys(i.customer_input).length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {Object.entries(i.customer_input).map(([k, v]) => (
            <span key={k} className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2 py-1 text-sky-800">{k}: <b className="ltr">{v}</b><CopyButton text={v} label="" /></span>
          ))}
        </div>
      )}
      {(i.provider_order_id || i.provider_status || i.provider_external_id) && (
        <div className="mt-3 text-xs text-ink-500">
          تأمین‌کننده: <span className="ltr">{i.provider_external_id || "—"}</span> · سفارش: <span className="ltr">{i.provider_order_id || "—"}</span> · وضعیت: <span className="ltr">{i.provider_status || "—"}</span>
          {i.provider_response != null && <button className="mr-2 font-bold text-brand-700" onClick={() => setRaw(!raw)}>{raw ? "پنهان" : "پاسخ خام"}</button>}
          {raw && <div className="mt-2"><Json value={i.provider_response} /></div>}
        </div>
      )}
      {i.last_error && <div className="mt-3 rounded-lg bg-danger-50 p-2 text-xs text-danger-600">{i.last_error}</div>}
      {i.delivery && (
        <div className="mt-3 rounded-xl border border-brand-100 bg-brand-50/50 p-3 text-sm">
          <div className="flex items-center justify-between"><b className="text-brand-800">اطلاعات تحویل · {faDateTime(i.delivered_at)}</b>
            <button className="text-xs font-bold text-brand-700" onClick={() => setShow(!show)}><Icon name="eye" className="inline h-4 w-4" /> {show ? "پنهان" : "نمایش"}</button></div>
          {show && <pre className="ltr mt-2 whitespace-pre-wrap break-all text-left font-mono text-xs">{i.delivery}</pre>}
        </div>
      )}
      {canDeliver && <button className="btn-primary mt-3 h-9 text-xs" onClick={onDeliver}><Icon name="check" className="h-4 w-4" />ثبت تحویل دستی</button>}
    </li>
  );
}

function DeliverDialog({ item, busy, onClose, onSubmit }: { item: Item; busy: boolean; onClose: () => void; onSubmit: (d: string) => void }) {
  const [text, setText] = useState("");
  return (
    <Modal open onClose={onClose} title={`تحویل دستی: ${item.title}`}>
      <p className="text-sm leading-7 text-ink-600">کد، لایسنس یا توضیحات تحویل را وارد کنید. این اطلاعات رمزنگاری‌شده ذخیره و فقط برای مشتری نمایش داده می‌شود.</p>
      <textarea aria-label="اطلاعات تحویل" className="input ltr mt-3 h-36 py-2 text-left font-mono" value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} autoFocus />
      <div className="mt-4 flex gap-2">
        <button className="btn-primary" disabled={busy || !text.trim()} onClick={() => onSubmit(text.trim())}>{busy ? <Spinner /> : "ثبت و تحویل"}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}
