"use client";
import { Suspense, useState } from "react";
import { ORDER_STATUS_FA } from "@/components/admin/labels";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, Field, Loading, Modal, Money, PageHeader, Pager, Panel, SearchBox, qs, useAction, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { REFUND_TONE, type RefundRequest } from "@/components/RefundRequestBox";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits } from "@/lib/format";

type Row = RefundRequest & { user_id: number; phone: string | null; full_name: string | null };
const TABS: [string, string][] = [["pending", "در انتظار بررسی"], ["approved", "تأییدشده"], ["rejected", "ردشده"], ["cancelled", "لغو کاربر"], ["", "همه"]];

export default function RefundsAdminPage() {
  return <RequirePerm perm={["orders.view"]}><Suspense fallback={<Loading />}><Refunds /></Suspense></RequirePerm>;
}

function Refunds() {
  const [f, set] = useUrlFilters(["status", "q", "page"] as const);
  const status = f.status === "all" ? "" : f.status || "pending";
  const { data, meta, error, loading, reload } = useAdminData<Row[]>(`/admin/refund-requests${qs({ status, q: f.q, page: f.page || 1 })}`);
  const [open, setOpen] = useState<Row | null>(null);
  const { href, can } = useAdmin();
  const counts = (meta?.counts || {}) as Record<string, number>;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="درخواست‌های بازپرداخت" subtitle="درخواست‌های مرجوعی/بازگشت وجه مشتریان. تأیید = بازپرداخت کامل مبلغ سفارش به کیف پول مشتری (ثبت در دفتر کل و اعلان به مشتری)." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {TABS.map(([k, l]) => {
          const active = (k || "all") === (f.status || "pending");
          return (
            <button key={l} onClick={() => set({ status: k || "all" })} aria-pressed={active}
              className={`chip py-2 transition ${active ? "bg-brand-solid text-white" : "bg-surface text-ink-600 shadow-[var(--shadow-soft)] hover:text-brand-700"}`}>
              {l}{k && counts[k] ? ` (${faDigits(counts[k])})` : ""}
            </button>
          );
        })}
        <div className="mr-auto w-full sm:w-72"><SearchBox value={f.q} onChange={(q) => set({ q })} placeholder="شمارهٔ درخواست، سفارش یا موبایل" /></div>
      </div>
      <Panel pad={false}>
        {loading && !data ? <Loading /> : (
          <DataTable rows={data || []} rowKey={(r) => r.number} empty="درخواستی با این فیلتر یافت نشد."
            cols={[
              { key: "n", label: "درخواست", render: (r) => <div><b className="ltr text-xs">{r.number}</b><div className="text-xs text-ink-400">{faDateTime(r.created_at)}</div></div> },
              { key: "o", label: "سفارش", render: (r) => r.order_number ? <a className="ltr text-xs font-bold text-brand-700" href={href(`/orders/${r.order_number}`)}>{r.order_number}</a> : "—" },
              { key: "u", label: "مشتری", render: (r) => <a className="text-xs" href={href(`/users/${r.user_id}`)}>{r.full_name || "—"}<div className="ltr text-ink-400">{r.phone}</div></a> },
              { key: "m", label: "مبلغ", render: (r) => <Money v={r.order_total} /> },
              { key: "r", label: "علت", render: (r) => <span className="text-xs">{r.reason_label}</span> },
              { key: "s", label: "وضعیت", render: (r) => <span className={`chip ${REFUND_TONE[r.status]}`}>{r.status_label}</span> },
              { key: "a", label: "", render: (r) => <button className={r.status === "pending" && can("finance.manage") ? "btn-primary h-8 px-3 text-xs" : "btn-ghost h-8 px-3 text-xs"} onClick={() => setOpen(r)}>{r.status === "pending" && can("finance.manage") ? "بررسی" : "جزئیات"}</button> },
            ]} />
        )}
        <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
      </Panel>
      {open && <ReviewDialog r={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
    </>
  );
}

function ReviewDialog({ r, onClose, onDone }: { r: Row; onClose: () => void; onDone: () => void }) {
  const { can, href } = useAdmin();
  const { run, busy } = useAction();
  const [note, setNote] = useState("");
  const decide = async (action: "approve" | "reject") => {
    const msg = action === "approve" ? "بازپرداخت انجام شد و مبلغ به کیف پول مشتری واریز شد." : "درخواست رد شد و به مشتری اطلاع داده شد.";
    if (await run(() => api(`/admin/refund-requests/${r.number}/${action}`, { body: { note: note.trim() || null } }), msg)) onDone();
  };
  const decidable = r.status === "pending" && can("finance.manage");
  return (
    <Modal open onClose={onClose} title={`درخواست ${r.number}`} wide>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-ink-400">سفارش</dt><dd><a className="ltr font-bold text-brand-700" href={href(`/orders/${r.order_number}`)}>{r.order_number}</a> · وضعیت فعلی: {ORDER_STATUS_FA[r.order_status || ""] || r.order_status || "—"}</dd></div>
        <div><dt className="text-xs text-ink-400">مبلغ بازپرداخت</dt><dd className="font-bold"><Money v={r.order_total} /></dd></div>
        <div><dt className="text-xs text-ink-400">مشتری</dt><dd>{r.full_name || "—"} <span className="ltr text-ink-500">{r.phone}</span></dd></div>
        <div><dt className="text-xs text-ink-400">ثبت</dt><dd>{faDateTime(r.created_at)}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-ink-400">علت و توضیح مشتری</dt><dd className="mt-1 rounded-xl bg-ink-50 p-3 leading-7"><b>{r.reason_label}:</b> {r.description}</dd></div>
        {r.admin_note && <div className="sm:col-span-2"><dt className="text-xs text-ink-400">یادداشت بررسی</dt><dd className="mt-1 leading-7">{r.admin_note}</dd></div>}
        {r.resolved_at && <div><dt className="text-xs text-ink-400">بررسی‌شده در</dt><dd>{faDateTime(r.resolved_at)}</dd></div>}
      </dl>
      {decidable ? (
        <>
          <Field label="پاسخ به مشتری" hint="برای رد الزامی است؛ در اعلان مشتری نمایش داده می‌شود و در لاگ ممیزی ثبت می‌شود." className="mt-4">
            <textarea className="input h-24 py-2 leading-7" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </Field>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => decide("approve")}>{busy ? <Spinner /> : <><Icon name="check" className="h-4 w-4" /> تأیید و بازپرداخت به کیف پول</>}</button>
            <button className="btn-danger" disabled={busy || note.trim().length < 3} onClick={() => decide("reject")}>رد درخواست</button>
            <button className="btn-ghost" onClick={onClose}>بستن</button>
          </div>
        </>
      ) : (
        <div className="mt-4 flex gap-2">
          {r.status === "pending" && <p className="text-xs text-sun-700">تصمیم‌گیری نیاز به دسترسی «مدیریت مالی» دارد.</p>}
          <button className="btn-ghost mr-auto" onClick={onClose}>بستن</button>
        </div>
      )}
    </Modal>
  );
}
