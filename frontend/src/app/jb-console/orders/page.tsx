"use client";
import { Suspense, useCallback } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, ExportButtons, Loading, Money, PageHeader, Pager, Panel, SearchBox, Select, qs, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { CHANNEL_FA, ORDER_STATUS, PAY_METHOD_FA } from "@/components/admin/labels";
import { StatusBadge } from "@/components/ui";
import { faDateTime, faDigits } from "@/lib/format";

type Row = { number: string; status: string; status_label: string; channel: string; total: string; payment_method: string | null; created_at: string; user_id: number; user_phone: string | null; item_count: number };

export default function OrdersPage() {
  return <RequirePerm perm={["orders.view"]}><Suspense fallback={<Loading />}><Orders /></Suspense></RequirePerm>;
}

function Orders() {
  const { href, can } = useAdmin();
  const [f, set] = useUrlFilters(["q", "status", "channel", "sort", "page"] as const);
  const query = { q: f.q, status: f.status, channel: f.channel, sort: f.sort || "newest", page: f.page || 1, page_size: 25 };
  const { data, meta, error, loading, reload } = useAdminData<Row[]>(`/admin/orders${qs(query)}`);
  const onQ = useCallback((q: string) => set({ q }), [set]);

  return (
    <>
      <PageHeader title="سفارش‌ها" subtitle="مدیریت و پیگیری همه سفارش‌های وب، تلگرام و بله"
        actions={(can("orders.manage") || can("finance.view")) && <ExportButtons url={(fmt) => `/api/v1/admin/orders-export${qs({ q: f.q, status: f.status, channel: f.channel, format: fmt })}`} />} />
      <Panel pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-4">
          <SearchBox value={f.q} onChange={onQ} placeholder="شماره سفارش یا موبایل" />
          <Select label="وضعیت" value={f.status} onChange={(status) => set({ status })} options={[["", "همه وضعیت‌ها"], ...ORDER_STATUS]} />
          <Select label="کانال" value={f.channel} onChange={(channel) => set({ channel })} options={[["", "همه کانال‌ها"], ...Object.entries(CHANNEL_FA)]} />
          <Select label="مرتب‌سازی" value={f.sort || "newest"} onChange={(sort) => set({ sort })} options={[["newest", "جدیدترین"], ["oldest", "قدیمی‌ترین"], ["total_desc", "بیشترین مبلغ"]]} />
        </div>
        {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : (
          <>
            <DataTable rows={data || []} rowKey={(r) => r.number} onRowHref={(r) => href(`/orders/${r.number}`)} empty="سفارشی با این فیلترها یافت نشد."
              cols={[
                { key: "n", label: "شماره", render: (r) => <span className="ltr">{r.number}</span> },
                { key: "u", label: "مشتری", render: (r) => <span className="ltr text-ink-600">{faDigits(r.user_phone || `#${r.user_id}`)}</span> },
                { key: "s", label: "وضعیت", render: (r) => <StatusBadge status={r.status} label={r.status_label} /> },
                { key: "t", label: "مبلغ", render: (r) => <Money v={r.total} /> },
                { key: "i", label: "اقلام", render: (r) => faDigits(r.item_count) },
                { key: "c", label: "کانال", render: (r) => CHANNEL_FA[r.channel] || r.channel },
                { key: "p", label: "پرداخت", render: (r) => (r.payment_method ? PAY_METHOD_FA[r.payment_method] || r.payment_method : "—") },
                { key: "d", label: "زمان ثبت", render: (r) => <span className="whitespace-nowrap text-xs text-ink-500">{faDateTime(r.created_at)}</span> },
              ]} />
            <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
          </>
        )}
      </Panel>
    </>
  );
}
