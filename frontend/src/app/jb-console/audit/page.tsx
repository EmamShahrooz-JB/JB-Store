"use client";
import { useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ErrorLine, ExportButtons, Json, Loading, PageHeader, Pager, Panel, qs, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { faDateTime, faDigits } from "@/lib/format";

type Log = { id: number; admin_id: number | null; admin: { phone: string; full_name: string | null } | null; action: string; entity_type: string | null; entity_id: string | null;
  before: unknown; after: unknown; ip: string | null; created_at: string };

const ENTITY_FA: Record<string, string> = {
  order: "سفارش", user: "کاربر", product: "محصول", category: "دسته‌بندی", coupon: "کد تخفیف", giftcard: "گیفت کارت", affiliate: "همکار", affiliate_payout: "تسویه همکار",
  setting: "تنظیمات", exchange_rate: "نرخ ارز", provider: "تأمین‌کننده", ticket: "تیکت", report: "گزارش/خروجی", refund: "استرداد", wallet: "کیف پول",
};
const ACTION_PREFIXES: [string, string][] = [
  ["", "همه عملیات"], ["order", "سفارش‌ها"], ["user", "کاربران"], ["product", "محصولات"], ["wallet", "کیف پول"], ["refund", "استرداد"], ["settings", "تنظیمات"],
  ["exchange_rate", "نرخ ارز"], ["coupon", "کد تخفیف"], ["giftcard", "گیفت کارت"], ["affiliate", "همکاری"], ["ticket", "تیکت"], ["finance", "خروجی مالی"], ["audit", "خروجی لاگ"],
];
const entityHref = (type: string | null, id: string | null): string | null => {
  if (!type || !id) return null;
  if (type === "order") return `/orders/${id}`;
  if (type === "user") return `/users/${id}`;
  if (type === "product") return `/products/${id}`;
  if (type === "ticket") return `/tickets/${id}`;
  return null;
};

export default function AuditPage() {
  return <RequirePerm perm={["audit.view"]}><Audit /></RequirePerm>;
}

function Audit() {
  const [f, set] = useUrlFilters(["action", "entity_type", "entity_id", "admin_id", "page"] as const);
  const params = { action: f.action, entity_type: f.entity_type, entity_id: f.entity_id, admin_id: f.admin_id };
  const { data, meta, error, loading, reload } = useAdminData<Log[]>(`/admin/audit-logs${qs({ ...params, page: f.page })}`);
  const [open, setOpen] = useState<number | null>(null);
  const { href } = useAdmin();
  return (
    <>
      <PageHeader title="لاگ ممیزی" subtitle="ثبت تغییرناپذیر همه اقدامات مدیران و سیستم (قبل/بعد)." actions={<ExportButtons url={(fmt) => `/api/v1/admin/audit-logs${qs({ ...params, format: fmt })}`} />} />
      <div className="mb-4 flex flex-wrap gap-2">
        <select aria-label="نوع عملیات" className="input h-10 w-auto" value={f.action} onChange={(e) => set({ action: e.target.value })}>
          {ACTION_PREFIXES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select aria-label="نوع موجودیت" className="input h-10 w-auto" value={f.entity_type} onChange={(e) => set({ entity_type: e.target.value })}>
          <option value="">همه موجودیت‌ها</option>
          {Object.entries(ENTITY_FA).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input aria-label="شناسه موجودیت" className="input ltr h-10 w-40" placeholder="شناسه موجودیت" value={f.entity_id} onChange={(e) => set({ entity_id: e.target.value.trim() })} />
        <input aria-label="شناسه مدیر" className="input ltr h-10 w-32" placeholder="شناسه مدیر" inputMode="numeric" value={f.admin_id} onChange={(e) => set({ admin_id: e.target.value.replace(/\D/g, "") })} />
        {Object.values(params).some(Boolean) && <button className="btn-ghost h-10 text-xs" onClick={() => set({ action: "", entity_type: "", entity_id: "", admin_id: "" })}>پاک کردن فیلترها</button>}
      </div>
      <Panel pad={false}>
        {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !data?.length ? <p className="p-10 text-center text-sm text-ink-400">رکوردی یافت نشد.</p> : (
          <ul className="divide-y divide-ink-100">
            {data.map((l) => {
              const link = entityHref(l.entity_type, l.entity_id);
              const hasDiff = l.before != null || l.after != null;
              return (
                <li key={l.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <span className="w-36 shrink-0 text-xs text-ink-500">{faDateTime(l.created_at)}</span>
                    <span className="on-dark ltr rounded-md bg-night-950 px-2 py-0.5 font-mono text-xs text-white">{l.action}</span>
                    <span className="text-xs">
                      {l.entity_type && (ENTITY_FA[l.entity_type] || l.entity_type)}{" "}
                      {l.entity_id && (link ? <a className="ltr font-bold text-brand-700" href={href(link)}>{l.entity_id}</a> : <span className="ltr font-bold">{l.entity_id}</span>)}
                    </span>
                    <span className="mr-auto text-xs">
                      {l.admin ? <a className="font-bold" href={href(`/users/${l.admin_id}`)}>{l.admin.full_name || faDigits(l.admin.phone)}</a> : <span className="text-ink-400">سیستم</span>}
                      {l.ip && <span className="text-ink-400"> · <span dir="ltr" className="inline-block">{l.ip === "cli" ? "خط فرمان" : l.ip}</span></span>}
                    </span>
                    {hasDiff && <button className="text-xs font-bold text-brand-700" onClick={() => setOpen(open === l.id ? null : l.id)}>{open === l.id ? "بستن" : "جزئیات"}</button>}
                  </div>
                  {open === l.id && (
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <div><div className="mb-1 text-xs font-bold text-ink-500">قبل</div>{l.before != null ? <Json value={l.before} /> : <span className="text-xs text-ink-400">—</span>}</div>
                      <div><div className="mb-1 text-xs font-bold text-ink-500">بعد</div>{l.after != null ? <Json value={l.after} /> : <span className="text-xs text-ink-400">—</span>}</div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
      </Panel>
    </>
  );
}
