"use client";
import { useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, Loading, PageHeader, Pager, Panel, SearchBox, qs, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, groupDigits } from "@/lib/format";

type Prov = { id: number; code: string; name: string; is_active: boolean; configured: boolean; last_check_at: string | null; last_check_ok: boolean | null;
  last_error: string | null; balance: string | null; balance_currency: string | null; account: Account | null; webhook_url: string | null };
type Account = { key?: string; name?: string | null; discount_percent?: number; special_rate_products?: number; lanes?: string[];
  daily_cap_usd?: number | null; spent_today_usd?: number };
const LANE_FA: Record<string, string> = { accounts: "اکانت و اشتراک", otp: "شماره مجازی", smm: "افزایش آمار شبکه‌های اجتماعی", games: "بازی" };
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
      <p className="mb-4 rounded-xl bg-ink-50 p-3 text-xs leading-6 text-ink-600">
        قیمت‌های آی‌آر مارکت به دلار است و نرخ تومان را منتشر نمی‌کند؛ نرخ دلار را از بخش «تنظیمات ← نرخ ارز» ثبت کنید.
        خدمات افزایش آمار (قیمت‌گذاری به ازای هر ۱۰۰۰ واحد) و شماره‌های مجازی پیامکی با روند تحویل یک‌مرحله‌ای فروشگاه سازگار نیستند و همگام نمی‌شوند.
      </p>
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
                کلید API تنظیم نشده و این تأمین‌کننده غیرفعال است. کلید خریدار (<span className="ltr font-mono">anb_…</span>) را از مدیر آی‌آر مارکت بگیرید،
                در متغیر <span className="ltr font-mono">IRMARKET_API_KEY</span> فایل env سرور قرار دهید و سرویس را راه‌اندازی مجدد کنید.
                آدرس و مسیرهای API از پیش مطابق مستندات رسمی (<span className="ltr font-mono">api.irmarket.store</span>) تنظیم شده‌اند.
              </p>
            )}
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl bg-ink-50 p-3"><dt className="text-xs text-ink-500">موجودی کیف پول</dt>
                <dd className="ltr mt-1 text-right font-bold">{p.balance !== null ? `${groupDigits(p.balance)} ${p.balance_currency || ""}` : "—"}</dd></div>
              <div className="rounded-xl bg-ink-50 p-3"><dt className="text-xs text-ink-500">آخرین بررسی</dt><dd className="mt-1 font-bold">{faDateTime(p.last_check_at)}</dd></div>
            </dl>
            {p.account && <AccountInfo a={p.account} />}
            {p.last_error && <p className="mt-3 rounded-xl bg-danger-50 p-3 text-xs text-danger-600">{p.last_error}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-ink-950/[0.06] p-3 text-xs">
              <Icon name="bolt" className={`h-4 w-4 ${p.webhook_url ? "text-mint-600" : "text-ink-400"}`} />
              <span className="font-bold">وبهوک:</span>
              {p.webhook_url
                ? <span className="ltr min-w-0 flex-1 truncate text-left font-mono text-ink-600" title={p.webhook_url}>{p.webhook_url}</span>
                : <span className="flex-1 text-ink-500">ثبت نشده — وضعیت سفارش‌ها هر ۶۰ ثانیه بررسی می‌شود</span>}
              <button className="btn-ghost h-8 text-xs" disabled={busy || !p.configured}
                onClick={async () => { const r = await run(() => api<{ url: string }>(`/admin/providers/${p.code}/webhook`, { method: "POST" }), p.webhook_url ? "کلید امضای وبهوک چرخانده شد" : "وبهوک ثبت شد"); if (r) reload(); }}>
                {p.webhook_url ? "چرخش کلید" : "ثبت وبهوک"}
              </button>
              {p.webhook_url && (
                <button className="btn-ghost h-8 text-xs text-danger-600" disabled={busy}
                  onClick={async () => { if (!window.confirm("وبهوک حذف شود؟ پس از حذف، وضعیت سفارش‌ها فقط با بررسی دوره‌ای به‌روز می‌شود.")) return;
                    const r = await run(() => api(`/admin/providers/${p.code}/webhook`, { method: "DELETE" }), "وبهوک حذف شد"); if (r) reload(); }}>
                  حذف
                </button>
              )}
            </div>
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

function AccountInfo({ a }: { a: Account }) {
  return (
    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-brand-50/60 p-3 text-xs">
      {a.key && <div className="flex justify-between gap-2"><dt className="text-ink-500">کلید</dt><dd className="ltr font-mono font-bold">{a.key}…</dd></div>}
      {a.discount_percent !== undefined && <div className="flex justify-between gap-2"><dt className="text-ink-500">تخفیف عمده</dt>
        <dd className="font-bold">{faDigits(a.discount_percent)}٪{a.special_rate_products ? ` · ${faDigits(a.special_rate_products)} محصول با نرخ ویژه` : ""}</dd></div>}
      <div className="flex justify-between gap-2"><dt className="text-ink-500">سقف خرید روزانه</dt>
        <dd className="ltr font-bold">{a.daily_cap_usd ? `$${a.spent_today_usd ?? 0} / $${a.daily_cap_usd}` : "بدون سقف"}</dd></div>
      {a.lanes && <div className="col-span-2 flex flex-wrap items-center gap-1.5"><dt className="text-ink-500">دسته‌های مجاز:</dt>
        {a.lanes.map((l) => <dd key={l} className="chip bg-surface text-ink-700">{LANE_FA[l] || l}</dd>)}</div>}
    </dl>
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
