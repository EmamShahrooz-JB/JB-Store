"use client";
import { Suspense, useCallback } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, Loading, PageHeader, Pager, Panel, SearchBox, Select, qs, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { PRIORITY, PRIORITY_FA, TICKET_CATEGORY_FA, TICKET_STATUS, TICKET_STATUS_FA } from "@/components/admin/labels";
import { StatusBadge } from "@/components/ui";
import { faDigits, timeAgo } from "@/lib/format";

type Row = { number: string; subject: string; category: string; priority: string; status: string; channel: string; updated_at: string; user_phone: string | null; ai_category: string | null; rating: number | null };
const PRI_STYLE: Record<string, string> = { urgent: "bg-danger-solid text-white", high: "bg-danger-50 text-danger-600", normal: "bg-ink-100 text-ink-600", low: "bg-ink-50 text-ink-400" };

export default function TicketsPage() {
  return <RequirePerm perm={["tickets.manage"]}><Suspense fallback={<Loading />}><Tickets /></Suspense></RequirePerm>;
}

function Tickets() {
  const { href } = useAdmin();
  const [f, set] = useUrlFilters(["q", "status", "priority", "page"] as const);
  const { data, meta, error, loading, reload } = useAdminData<Row[]>(`/admin/tickets${qs({ q: f.q, status: f.status, priority: f.priority, page: f.page || 1, page_size: 25 })}`);
  const onQ = useCallback((q: string) => set({ q }), [set]);
  return (
    <>
      <PageHeader title="تیکت‌های پشتیبانی" subtitle="تیکت‌های در انتظار پاسخ پشتیبانی در اولویت هستند" />
      <Panel pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-4">
          <SearchBox value={f.q} onChange={onQ} placeholder="شماره، موضوع یا موبایل" />
          <Select label="وضعیت" value={f.status} onChange={(status) => set({ status })} options={[["", "همه وضعیت‌ها"], ...TICKET_STATUS]} />
          <Select label="اولویت" value={f.priority} onChange={(priority) => set({ priority })} options={[["", "همه اولویت‌ها"], ...PRIORITY]} />
        </div>
        {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : (
          <>
            <DataTable rows={data || []} rowKey={(r) => r.number} onRowHref={(r) => href(`/tickets/${r.number}`)} empty="تیکتی یافت نشد."
              cols={[
                { key: "n", label: "شماره", render: (r) => <span className="ltr">{r.number}</span> },
                { key: "s", label: "موضوع", render: (r) => <span className="line-clamp-1 max-w-xs">{r.subject}</span> },
                { key: "u", label: "کاربر", render: (r) => <span className="ltr text-ink-500">{faDigits(r.user_phone || "")}</span> },
                { key: "c", label: "دسته", render: (r) => <span className="text-xs">{TICKET_CATEGORY_FA[r.category] || r.category}{r.ai_category && <span className="text-ink-400"> · AI: {r.ai_category}</span>}</span> },
                { key: "p", label: "اولویت", render: (r) => <span className={`chip ${PRI_STYLE[r.priority] || ""}`}>{PRIORITY_FA[r.priority] || r.priority}</span> },
                { key: "st", label: "وضعیت", render: (r) => <StatusBadge status={r.status} label={TICKET_STATUS_FA[r.status]} /> },
                { key: "t", label: "آخرین فعالیت", render: (r) => <span className="whitespace-nowrap text-xs text-ink-500">{timeAgo(r.updated_at)}</span> },
              ]} />
            <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
          </>
        )}
      </Panel>
    </>
  );
}
