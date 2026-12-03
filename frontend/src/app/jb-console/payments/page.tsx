"use client";
import { Suspense, useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, Json, Kpi, Loading, Modal, Money, PageHeader, Pager, Panel, SearchBox, Select, qs, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { CopyButton, StatusBadge } from "@/components/ui";
import { faDateTime, faDigits } from "@/lib/format";

type Pay = {
  id: string; purpose: "order" | "wallet_topup"; gateway: "zarinpal" | "wallet"; amount: string; status: string; authority: string | null; ref_id: string | null;
  card_pan: string | null; channel: string | null; failure_reason: string | null; order_number: string | null; user_id: number; phone: string | null;
  created_at: string; verified_at: string | null;
};
type Detail = Pay & { expires_at: string | null; events: { type: string; data: unknown; created_at: string }[] };

const STATUS_FA: Record<string, string> = { initiated: "ایجادشده", pending: "در انتظار بازگشت از درگاه", succeeded: "موفق", failed: "ناموفق", expired: "منقضی" };
const PURPOSE_FA: Record<string, string> = { order: "پرداخت سفارش", wallet_topup: "شارژ کیف پول" };
const GATEWAY_FA: Record<string, string> = { zarinpal: "زرین‌پال", wallet: "کیف پول" };
const CHANNEL_FA: Record<string, string> = { web: "وب", telegram: "تلگرام", bale: "بله" };

export default function PaymentsAdminPage() {
  return <RequirePerm perm={["finance.view"]}><Suspense fallback={<Loading />}><Payments /></Suspense></RequirePerm>;
}

function Payments() {
  const [f, set] = useUrlFilters(["status", "gateway", "purpose", "q", "from", "to", "page"] as const);
  const { data, meta, error, loading, reload } = useAdminData<Pay[]>(`/admin/payments${qs({ status: f.status, gateway: f.gateway, purpose: f.purpose, q: f.q, date_from: f.from, date_to: f.to, page: f.page || 1 })}`);
  const [open, setOpen] = useState<string | null>(null);
  const { href } = useAdmin();
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="پرداخت‌ها" subtitle="همهٔ تراکنش‌های درگاه و کیف پول با کد رهگیری، شمارهٔ کارت (ماسک‌شده) و تاریخچهٔ رویدادها. اطلاعات حساس کارت ذخیره نمی‌شود." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label="پرداخت موفق (فیلتر فعلی)" value={faDigits(Number(meta?.succeeded_count ?? 0))} icon="check" tone="mint" />
        <Kpi label="مبلغ موفق (فیلتر فعلی)" value={<Money v={(meta?.succeeded_amount as string) || "0"} />} icon="coin" tone="brand" />
        <Kpi label="کل نتایج" value={faDigits(meta?.total ?? 0)} icon="list" tone="ink" />
      </div>
      <Panel pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-950/[0.06] p-3">
          <div className="w-full sm:w-64"><SearchBox value={f.q} onChange={(q) => set({ q })} placeholder="سفارش، کد رهگیری، Authority، موبایل" /></div>
          <Select label="وضعیت" value={f.status} onChange={(status) => set({ status })} options={[["", "همهٔ وضعیت‌ها"], ...Object.entries(STATUS_FA)]} />
          <Select label="درگاه" value={f.gateway} onChange={(gateway) => set({ gateway })} options={[["", "همهٔ روش‌ها"], ...Object.entries(GATEWAY_FA)]} />
          <Select label="نوع" value={f.purpose} onChange={(purpose) => set({ purpose })} options={[["", "همهٔ انواع"], ...Object.entries(PURPOSE_FA)]} />
          <div className="flex items-center gap-2">
            <JalaliDatePicker className="h-10 w-36" ariaLabel="از تاریخ" placeholder="از تاریخ" value={f.from} onChange={(from) => set({ from })} />
            <span className="text-xs text-ink-400">تا</span>
            <JalaliDatePicker className="h-10 w-36" ariaLabel="تا تاریخ" placeholder="تا تاریخ" value={f.to} min={f.from || undefined} onChange={(to) => set({ to })} />
          </div>
        </div>
        {loading && !data ? <Loading /> : (
          <DataTable rows={data || []} rowKey={(p) => p.id} empty="پرداختی با این فیلترها یافت نشد."
            cols={[
              { key: "d", label: "زمان", render: (p) => <span className="text-xs">{faDateTime(p.created_at)}</span> },
              { key: "t", label: "نوع", render: (p) => <span className="text-xs">{PURPOSE_FA[p.purpose]}{p.order_number && <a className="ltr block font-bold text-brand-700" href={href(`/orders/${p.order_number}`)}>{p.order_number}</a>}</span> },
              { key: "u", label: "کاربر", render: (p) => <a className="ltr text-xs" href={href(`/users/${p.user_id}`)}>{p.phone || `#${p.user_id}`}</a> },
              { key: "g", label: "روش", render: (p) => <span className="text-xs">{GATEWAY_FA[p.gateway]}{p.channel && <span className="text-ink-400"> · {CHANNEL_FA[p.channel] || p.channel}</span>}</span> },
              { key: "m", label: "مبلغ", render: (p) => <b><Money v={p.amount} /></b> },
              { key: "r", label: "کد رهگیری", render: (p) => p.ref_id ? <span className="ltr text-xs font-bold">{p.ref_id}</span> : "—" },
              { key: "s", label: "وضعیت", render: (p) => <StatusBadge status={p.status} label={STATUS_FA[p.status] || p.status} /> },
              { key: "a", label: "", render: (p) => <button className="btn-ghost h-8 px-3 text-xs" onClick={() => setOpen(p.id)}>جزئیات</button> },
            ]} />
        )}
        <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
      </Panel>
      {open && <PaymentDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function PaymentDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: p, error, loading } = useAdminData<Detail>(`/admin/payments/${id}`);
  const rows: [string, React.ReactNode][] = p ? [
    ["شناسه", <span key="i" className="ltr flex items-center gap-1 text-xs">{p.id} <CopyButton text={p.id} label="" /></span>],
    ["نوع", PURPOSE_FA[p.purpose]], ["روش", GATEWAY_FA[p.gateway]], ["مبلغ", <Money key="m" v={p.amount} />],
    ["وضعیت", <StatusBadge key="s" status={p.status} label={STATUS_FA[p.status] || p.status} />],
    ["Authority", p.authority ? <span key="a" className="ltr text-xs">{p.authority}</span> : "—"], ["کد رهگیری", p.ref_id || "—"],
    ["کارت (ماسک)", p.card_pan ? <span key="c" className="ltr">{p.card_pan}</span> : "—"], ["کانال", p.channel ? CHANNEL_FA[p.channel] || p.channel : "—"],
    ["ایجاد", faDateTime(p.created_at)], ["تأیید", p.verified_at ? faDateTime(p.verified_at) : "—"], ["انقضا", p.expires_at ? faDateTime(p.expires_at) : "—"],
    ...(p.failure_reason ? [["علت خطا", <span key="f" className="text-danger-600">{p.failure_reason}</span>] as [string, React.ReactNode]] : []),
  ] : [];
  return (
    <Modal open onClose={onClose} title="جزئیات پرداخت" wide>
      {loading && !p ? <Loading /> : error ? <ErrorLine text={error} /> : p && (
        <>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {rows.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-3 border-b border-ink-50 py-1.5"><dt className="text-xs text-ink-400">{k}</dt><dd className="text-left">{v}</dd></div>)}
          </dl>
          <h3 className="mb-2 mt-5 text-sm font-bold">رویدادها</h3>
          {p.events.length === 0 ? <p className="text-xs text-ink-400">رویدادی ثبت نشده است.</p> : (
            <ol className="space-y-2">
              {p.events.map((e, i) => (
                <li key={i} className="rounded-xl bg-ink-50 p-3 text-xs">
                  <div className="flex justify-between gap-2"><b className="ltr">{e.type}</b><span className="text-ink-400">{faDateTime(e.created_at)}</span></div>
                  {e.data != null && <div className="mt-2"><Json value={e.data} /></div>}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </Modal>
  );
}
