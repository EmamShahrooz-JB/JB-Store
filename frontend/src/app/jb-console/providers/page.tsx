"use client";
import { useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, Loading, PageHeader, Pager, Panel, SearchBox, qs, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, groupDigits } from "@/lib/format";

type Prov = { id: number; code: string; name: string; is_active: boolean; configured: boolean; last_check_at: string | null; last_check_ok: boolean | null;
  last_error: string | null; balance: string | null; balance_currency: string | null };
type PP = { id: number; external_id: string; title: string; cost_price: string | null; currency: string | null; in_stock: boolean; stock: number | null; synced_at: string | null };

export default function ProvidersPage() {
  return <RequirePerm perm={["providers.manage"]}><Providers /></RequirePerm>;
}

function Providers() {
  const { data, error, loading, reload } = useAdminData<Prov[]>("/admin/providers");
  const { run, busy } = useAction();
  const [sel, setSel] = useState<string | null>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="تأمین‌کنندگان" subtitle="اتصال API، موجودی کیف پول تأمین‌کننده و همگام‌سازی محصولات" />
      <div className="grid gap-4 lg:grid-cols-2">
        {(data || []).map((p) => (
          <div key={p.code} className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-extrabold">{p.name}</div>
                <div className="ltr text-right text-xs text-ink-400">{p.code}</div>
              </div>
              <span className={`chip ${!p.configured ? "bg-ink-100 text-ink-500" : p.last_check_ok ? "bg-brand-50 text-brand-700" : p.last_check_ok === false ? "bg-danger-50 text-danger-600" : "bg-sun-100 text-sun-600"}`}>
                {!p.configured ? "پیکربندی نشده" : p.last_check_ok ? "متصل" : p.last_check_ok === false ? "خطای اتصال" : "بررسی نشده"}
              </span>
            </div>
            {!p.configured && (
              <p className="mt-3 rounded-xl bg-sun-100/60 p-3 text-xs leading-6 text-ink-700">
                کلید API تنظیم نشده و این تأمین‌کننده غیرفعال است. متغیرهای <span className="ltr font-mono">IRMARKET_API_BASE_URL</span> و <span className="ltr font-mono">IRMARKET_API_KEY</span> را در فایل env سرور تنظیم و سرویس را راه‌اندازی مجدد کنید.
              </p>
            )}
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl bg-ink-50 p-3"><dt className="text-xs text-ink-500">موجودی کیف پول</dt>
                <dd className="ltr mt-1 text-right font-bold">{p.balance !== null ? `${groupDigits(p.balance)} ${p.balance_currency || ""}` : "—"}</dd></div>
              <div className="rounded-xl bg-ink-50 p-3"><dt className="text-xs text-ink-500">آخرین بررسی</dt><dd className="mt-1 font-bold">{faDateTime(p.last_check_at)}</dd></div>
            </dl>
            {p.last_error && <p className="mt-3 rounded-xl bg-danger-50 p-3 text-xs text-danger-600">{p.last_error}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-outline h-9 text-xs" disabled={busy || !p.configured}
                onClick={async () => { const r = await run(() => api<{ ok: boolean; error: string | null }>(`/admin/providers/${p.code}/check`, { method: "POST" })); if (r) reload(); }}>
                <Icon name="refresh" className="h-4 w-4" />بررسی اتصال و موجودی
              </button>
              <button className="btn-outline h-9 text-xs" disabled={busy || !p.configured}
                onClick={async () => { const r = await run(() => api<{ synced: number }>(`/admin/providers/${p.code}/sync`, { method: "POST" })); if (r) { reload(); setSel(p.code); } }}>
                {busy ? <Spinner className="h-4 w-4" /> : <Icon name="download" className="h-4 w-4" />}همگام‌سازی محصولات
              </button>
              <button className="btn-ghost h-9 text-xs" onClick={() => setSel(sel === p.code ? null : p.code)}><Icon name="list" className="h-4 w-4" />محصولات همگام‌شده</button>
            </div>
          </div>
        ))}
      </div>
      {sel && <ProviderProducts code={sel} />}
    </>
  );
}

function ProviderProducts({ code }: { code: string }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { data, meta, error, loading } = useAdminData<PP[]>(`/admin/providers/${code}/products${qs({ q, page, page_size: 50 })}`);
  return (
    <Panel className="mt-5" pad={false} title={`محصولات ${code}`} actions={<SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="جست‌وجو" />}>
      {error ? <div className="p-4"><ErrorLine text={error} /></div> : loading && !data ? <Loading /> : (
        <>
          <DataTable rows={data || []} rowKey={(r) => r.id} empty="محصولی همگام نشده است."
            cols={[
              { key: "e", label: "شناسه", render: (r) => <span className="ltr font-mono text-xs">{r.external_id}</span> },
              { key: "t", label: "عنوان", render: (r) => r.title },
              { key: "c", label: "قیمت تأمین", render: (r) => <span className="ltr">{r.cost_price ? `${groupDigits(r.cost_price)} ${r.currency || ""}` : "—"}</span> },
              { key: "s", label: "موجودی", render: (r) => (r.in_stock ? (r.stock !== null ? faDigits(r.stock) : "موجود") : <span className="text-danger-600">ناموجود</span>) },
              { key: "d", label: "همگام‌سازی", render: (r) => <span className="text-xs text-ink-500">{faDateTime(r.synced_at)}</span> },
            ]} />
          <Pager meta={meta} onPage={setPage} />
        </>
      )}
    </Panel>
  );
}
