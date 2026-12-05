"use client";
import { Suspense, useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, Kpi, Loading, Modal, PageHeader, Pager, Panel, SearchBox, qs, useAction, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDigits, timeAgo, toLatinDigits } from "@/lib/format";

type Variant = { id: number; title: string; stock: number | null; is_active: boolean };
type Row = {
  id: number; slug: string; title: string; image_url: string | null; status: string; is_visible: boolean; fulfillment_type: string; stock: number | null;
  sales_count: number; provider_in_stock: boolean | null; provider_stock: number | null; provider_synced_at: string | null; waiting_alerts: number; variants: Variant[];
};
const FILTERS: [string, string][] = [["attention", "نیازمند توجه"], ["out", "ناموجود"], ["low", "رو به اتمام"], ["tracked", "با موجودی محدود"], ["unlimited", "بدون محدودیت"], ["all", "همه"]];

export default function InventoryPage() {
  return <RequirePerm perm={["products.manage"]}><Suspense fallback={<Loading />}><Inventory /></Suspense></RequirePerm>;
}

function StockChip({ r, low }: { r: Row; low: number }) {
  if (r.fulfillment_type === "provider") {
    if (r.provider_in_stock === false) return <span className="chip bg-danger-50 text-danger-600">ناموجود نزد تأمین‌کننده</span>;
    return <span className="chip bg-sky-50 text-sky-800">تأمین‌کننده{r.provider_stock != null ? ` · ${faDigits(r.provider_stock)}` : ""}</span>;
  }
  if (r.stock === null) return <span className="chip bg-ink-100 text-ink-500">بدون محدودیت</span>;
  if (r.stock <= 0) return <span className="chip bg-danger-50 text-danger-600">ناموجود</span>;
  if (r.stock <= low) return <span className="chip bg-sun-100 text-sun-700">{faDigits(r.stock)} عدد · کم</span>;
  return <span className="chip bg-mint-100 text-mint-600">{faDigits(r.stock)} عدد</span>;
}

function Inventory() {
  const [f, set] = useUrlFilters(["filter", "q", "page"] as const);
  const filter = f.filter || "attention";
  const { data, meta, error, loading, reload } = useAdminData<Row[]>(`/admin/inventory${qs({ filter, q: f.q, page: f.page || 1 })}`);
  const [edit, setEdit] = useState<Row | null>(null);
  const { href } = useAdmin();
  const low = Number(meta?.low_threshold ?? 5);
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="موجودی انبار" subtitle={`محصولات دستی با موجودی محدود و وضعیت موجودی تأمین‌کننده‌ها. «کم» یعنی ${faDigits(low)} عدد یا کمتر. با موجود شدن محصول، کاربرانی که «خبرم کن» زده‌اند خودکار مطلع می‌شوند.`} />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Kpi label="ناموجود" value={faDigits(Number(meta?.out_count ?? 0))} icon="outOfStock" tone="danger" />
        <Kpi label="رو به اتمام" value={faDigits(Number(meta?.low_count ?? 0))} icon="lowStock" tone="sun" />
      </div>
      <Panel pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-950/[0.06] p-3">
          {FILTERS.map(([k, l]) => (
            <button key={k} onClick={() => set({ filter: k === "attention" ? "" : k })} aria-pressed={filter === k}
              className={`chip py-2 transition ${filter === k ? "bg-brand-solid text-white" : "bg-ink-50 text-ink-600 hover:bg-brand-50"}`}>{l}</button>
          ))}
          <div className="mr-auto w-full sm:w-64"><SearchBox value={f.q} onChange={(q) => set({ q })} placeholder="نام محصول" /></div>
        </div>
        {loading && !data ? <Loading /> : (
          <DataTable rows={data || []} rowKey={(r) => r.id} empty={filter === "attention" ? "همه چیز مرتب است؛ محصول ناموجود یا رو به اتمامی نداریم." : "موردی یافت نشد."}
            cols={[
              { key: "t", label: "محصول", render: (r) => (
                <div className="min-w-0">
                  <a className="font-bold hover:text-brand-700" href={href(`/products/${r.id}`)}>{r.title}</a>
                  <div className="text-xs text-ink-400">{r.fulfillment_type === "provider" ? "تأمین‌کننده" : "دستی"}{r.status !== "active" || !r.is_visible ? " · پنهان/غیرفعال" : ""}</div>
                </div>
              ) },
              { key: "s", label: "موجودی", render: (r) => <StockChip r={r} low={low} /> },
              { key: "v", label: "تنوع‌ها", render: (r) => r.variants.filter((v) => v.is_active).length ? (
                <ul className="space-y-0.5 text-xs">{r.variants.filter((v) => v.is_active).map((v) => (
                  <li key={v.id}>{v.title}: <b className={v.stock !== null && v.stock <= 0 ? "text-danger-600" : ""}>{v.stock === null ? "∞" : faDigits(v.stock)}</b></li>
                ))}</ul>
              ) : "—" },
              { key: "w", label: "منتظر موجودی", render: (r) => r.waiting_alerts ? <span className="chip bg-brand-50 text-brand-700"><Icon name="bell" className="h-3.5 w-3.5" /> {faDigits(r.waiting_alerts)}</span> : "—" },
              { key: "sl", label: "فروش", render: (r) => faDigits(r.sales_count) },
              { key: "sy", label: "همگام‌سازی", render: (r) => r.provider_synced_at ? <span className="text-xs text-ink-400">{timeAgo(r.provider_synced_at)}</span> : "—" },
              { key: "a", label: "", render: (r) => r.fulfillment_type === "provider" ? <a className="btn-ghost h-8 px-2 text-xs" href={href("/providers")}>تأمین‌کننده</a>
                : <button className="btn-outline h-8 px-3 text-xs" onClick={() => setEdit(r)}><Icon name="edit" className="h-3.5 w-3.5" /> ویرایش</button> },
            ]} />
        )}
        <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
      </Panel>
      {edit && <StockDialog r={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
    </>
  );
}

const parse = (v: string): number | null | "bad" => {
  const t = toLatinDigits(v).trim();
  if (t === "") return null;
  return /^\d{1,7}$/.test(t) ? Number(t) : "bad";
};

function StockDialog({ r, onClose, onDone }: { r: Row; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [stock, setStock] = useState(r.stock === null ? "" : String(r.stock));
  const variants = r.variants.filter((v) => v.is_active);
  const [vs, setVs] = useState<Record<number, string>>(Object.fromEntries(variants.map((v) => [v.id, v.stock === null ? "" : String(v.stock)])));
  const parsed = parse(stock);
  const vParsed = variants.map((v) => ({ id: v.id, stock: parse(vs[v.id] ?? "") }));
  const invalid = parsed === "bad" || vParsed.some((v) => v.stock === "bad");
  const save = async () => {
    if (invalid) return;
    const body = { stock: parsed, variants: vParsed.map((v) => ({ id: v.id, stock: v.stock as number | null })) };
    if (await run(() => api(`/admin/inventory/${r.id}`, { method: "PUT", body }), "موجودی به‌روز شد.")) onDone();
  };
  const bump = (d: number) => { const n = parse(stock); setStock(String(Math.max(0, (typeof n === "number" ? n : 0) + d))); };
  return (
    <Modal open onClose={onClose} title={`موجودی «${r.title}»`}>
      <label className="label" htmlFor="inv-stock">موجودی محصول</label>
      <div className="flex items-center gap-2">
        <button type="button" className="btn-outline h-11 w-11 p-0" aria-label="کم کردن" onClick={() => bump(-1)}><Icon name="minus" className="h-4 w-4" /></button>
        <input id="inv-stock" className="input ltr flex-1 text-center" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} placeholder="بدون محدودیت" />
        <button type="button" className="btn-outline h-11 w-11 p-0" aria-label="افزودن" onClick={() => bump(1)}><Icon name="plus" className="h-4 w-4" /></button>
        <button type="button" className="btn-ghost h-11 text-xs" onClick={() => setStock("")}>نامحدود</button>
      </div>
      <p className="mt-1 text-xs text-ink-400">خالی = بدون محدودیت؛ ۰ = ناموجود.</p>
      {variants.length > 0 && (
        <div className="mt-4 space-y-2">
          <h3 className="text-sm font-bold">تنوع‌ها</h3>
          {variants.map((v) => (
            <div key={v.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm">{v.title}</span>
              <input className="input ltr w-32 text-center" inputMode="numeric" aria-label={`موجودی ${v.title}`} value={vs[v.id] ?? ""} placeholder="∞"
                onChange={(e) => setVs((x) => ({ ...x, [v.id]: e.target.value }))} />
            </div>
          ))}
        </div>
      )}
      {invalid && <p className="mt-2 text-xs text-danger-600">فقط عدد صحیح نامنفی وارد کنید.</p>}
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy || invalid} onClick={save}>{busy ? <Spinner /> : "ذخیره"}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}
