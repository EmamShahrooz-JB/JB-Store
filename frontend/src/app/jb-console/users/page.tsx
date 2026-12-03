"use client";
import { Suspense, useCallback } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, ExportButtons, Loading, Money, PageHeader, Pager, Panel, SearchBox, Select, qs, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { USER_STATUS_FA } from "@/components/admin/labels";
import { StatusBadge } from "@/components/ui";
import { faDate, faDigits } from "@/lib/format";

type Row = { id: number; phone: string | null; full_name: string | null; email: string | null; is_staff: boolean; status: string; created_at: string; roles: string[]; wallet_balance: string;
  identities: { platform: string; username: string | null }[] };

export default function UsersPage() {
  return <RequirePerm perm={["users.view"]}><Suspense fallback={<Loading />}><Users /></Suspense></RequirePerm>;
}

function Users() {
  const { href, can } = useAdmin();
  const [f, set] = useUrlFilters(["q", "status", "staff", "page"] as const);
  const query = { q: f.q, status: f.status, staff: f.staff, page: f.page || 1, page_size: 25 };
  const { data, meta, error, loading, reload } = useAdminData<Row[]>(`/admin/users${qs(query)}`);
  const onQ = useCallback((q: string) => set({ q }), [set]);
  return (
    <>
      <PageHeader title="کاربران" subtitle="مشتریان و کارکنان؛ هویت یکپارچه وب، تلگرام و بله"
        actions={can("users.manage") && <ExportButtons url={(fmt) => `/api/v1/admin/users-export${qs({ q: f.q, status: f.status, staff: f.staff, format: fmt })}`} />} />
      <Panel pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-4">
          <SearchBox value={f.q} onChange={onQ} placeholder="موبایل، نام یا ایمیل" />
          <Select label="وضعیت" value={f.status} onChange={(status) => set({ status })} options={[["", "همه وضعیت‌ها"], ["active", "فعال"], ["blocked", "مسدود"]]} />
          <Select label="نوع" value={f.staff} onChange={(staff) => set({ staff })} options={[["", "همه کاربران"], ["true", "فقط کارکنان"], ["false", "فقط مشتریان"]]} />
        </div>
        {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : (
          <>
            <DataTable rows={data || []} rowKey={(r) => r.id} onRowHref={(r) => href(`/users/${r.id}`)}
              cols={[
                { key: "p", label: "موبایل", render: (r) => <span className="ltr">{r.phone ? faDigits(r.phone) : `#${faDigits(r.id)}`}</span> },
                { key: "n", label: "نام", render: (r) => r.full_name || <span className="text-ink-300">—</span> },
                { key: "s", label: "وضعیت", render: (r) => <StatusBadge status={r.status === "active" ? "succeeded" : "failed"} label={USER_STATUS_FA[r.status] || r.status} /> },
                { key: "r", label: "نقش", render: (r) => (r.is_staff ? <span className="chip bg-inverse text-on-inverse">کارمند</span> : <span className="text-xs text-ink-400">مشتری</span>) },
                { key: "i", label: "اتصال‌ها", render: (r) => <span className="text-xs text-ink-500">{r.identities.map((i) => (i.platform === "telegram" ? "تلگرام" : i.platform === "bale" ? "بله" : i.platform)).join("، ") || "—"}</span> },
                { key: "w", label: "کیف پول", render: (r) => <Money v={r.wallet_balance} /> },
                { key: "d", label: "عضویت", render: (r) => <span className="text-xs text-ink-500">{faDate(r.created_at)}</span> },
              ]} />
            <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
          </>
        )}
      </Panel>
    </>
  );
}
