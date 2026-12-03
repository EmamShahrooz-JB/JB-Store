"use client";
import { useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { ConfirmAction, DataTable, ErrorLine, Field, Loading, Modal, PageHeader, Panel, Toggle, qs, useAction, useAdminData } from "@/components/admin/kit";
import { MediaInput } from "@/components/admin/MediaInput";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDigits, toLatinDigits } from "@/lib/format";

type Brand = { id: number; slug: string; name: string; name_en: string | null; logo_url: string | null; description: string | null; sort_order: number;
  is_active: boolean; deleted: boolean; product_count: number };

export default function BrandsAdminPage() {
  return <RequirePerm perm={["products.manage"]}><Brands /></RequirePerm>;
}

function Brands() {
  const [showDeleted, setShowDeleted] = useState(false);
  const { data, error, loading, reload } = useAdminData<Brand[]>(`/admin/brands${qs({ deleted: showDeleted || undefined })}`);
  const [edit, setEdit] = useState<Brand | "new" | null>(null);
  const [del, setDel] = useState<Brand | null>(null);
  const { run, busy } = useAction();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="برندها" subtitle="برند هر محصول را در ویرایش محصول انتخاب کنید؛ صفحهٔ عمومی هر برند با نامک آن (مسیر brand) ساخته می‌شود."
        actions={<button className="btn-primary h-10" onClick={() => setEdit("new")}><Icon name="plus" className="h-4 w-4" />برند جدید</button>} />
      <Panel pad={false} actions={<Toggle size="sm" checked={showDeleted} onChange={setShowDeleted} label="فقط حذف‌شده‌ها" />}>
        <DataTable rows={data || []} rowKey={(b) => b.id} empty="هنوز برندی ثبت نشده است."
          cols={[
            { key: "n", label: "برند", render: (b) => (
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-ink-50 font-black text-brand-700">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {b.logo_url ? <img src={b.logo_url} alt="" className="h-full w-full object-contain p-1" /> : (b.name_en || b.name).charAt(0)}
                </span>
                <div><b>{b.name}</b>{b.name_en && <div className="ltr text-xs text-ink-400">{b.name_en}</div>}</div>
              </div>
            ) },
            { key: "s", label: "نامک", render: (b) => <a className="ltr text-xs font-bold text-brand-700" href={`/brand/${encodeURIComponent(b.slug)}`} target="_blank" rel="noreferrer">{b.slug}</a> },
            { key: "c", label: "محصول", render: (b) => faDigits(b.product_count) },
            { key: "o", label: "ترتیب", render: (b) => faDigits(b.sort_order) },
            { key: "st", label: "وضعیت", render: (b) => b.deleted ? <span className="chip bg-danger-50 text-danger-600">حذف‌شده</span>
              : b.is_active ? <span className="chip bg-mint-100 text-mint-600">فعال</span> : <span className="chip bg-ink-100 text-ink-500">غیرفعال</span> },
            { key: "a", label: "", render: (b) => b.deleted ? (
              <button className="btn-ghost h-8 px-2 text-xs" disabled={busy} onClick={async () => { if (await run(() => api(`/admin/brands/${b.id}/restore`, { method: "POST" }), "برند بازیابی شد.")) reload(); }}>بازیابی</button>
            ) : (
              <div className="flex gap-1">
                <button className="btn-ghost h-8 w-8 p-0" aria-label="ویرایش" onClick={() => setEdit(b)}><Icon name="edit" className="h-4 w-4" /></button>
                <button className="btn-ghost h-8 w-8 p-0 text-danger-600" aria-label="حذف" onClick={() => setDel(b)}><Icon name="trash" className="h-4 w-4" /></button>
              </div>
            ) },
          ]} />
      </Panel>
      {edit && <BrandDialog b={edit === "new" ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      <ConfirmAction open={!!del} onClose={() => setDel(null)} busy={busy} danger title={`حذف برند ${del?.name}`} confirmLabel="حذف"
        text="برند از فروشگاه پنهان می‌شود و محصولاتش بدون برند نمایش داده می‌شوند. حذف نرم است و قابل بازیابی."
        onConfirm={async () => { if (del && (await run(() => api(`/admin/brands/${del.id}`, { method: "DELETE" }), "برند حذف شد."))) { setDel(null); reload(); } }} />
    </>
  );
}

function BrandDialog({ b, onClose, onDone }: { b: Brand | null; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({ name: b?.name || "", name_en: b?.name_en || "", slug: b?.slug || "", logo_url: b?.logo_url || "", description: b?.description || "",
    sort_order: String(b?.sort_order ?? 0), is_active: b?.is_active ?? true });
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const body = { name: f.name.trim(), name_en: f.name_en.trim() || null, slug: f.slug.trim() || null, logo_url: f.logo_url.trim() || null,
      description: f.description.trim() || null, sort_order: Number(toLatinDigits(f.sort_order)) || 0, is_active: f.is_active };
    if (await run(() => api(b ? `/admin/brands/${b.id}` : "/admin/brands", { method: b ? "PUT" : "POST", body }), "برند ذخیره شد.")) onDone();
  };
  return (
    <Modal open onClose={onClose} title={b ? `ویرایش ${b.name}` : "برند جدید"} wide>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="نام فارسی *"><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={80} /></Field>
        <Field label="نام لاتین"><input className="input ltr" value={f.name_en} onChange={(e) => set("name_en", e.target.value)} maxLength={80} /></Field>
        <Field label="نامک (slug)" hint="خالی = ساخت خودکار از نام لاتین/فارسی"><input className="input ltr" value={f.slug} onChange={(e) => set("slug", e.target.value)} maxLength={80} /></Field>
        <Field label="ترتیب نمایش" hint="عدد کوچک‌تر = بالاتر"><input className="input ltr" inputMode="numeric" value={f.sort_order} onChange={(e) => set("sort_order", e.target.value)} /></Field>
        <Field label="لوگو" className="md:col-span-2"><MediaInput value={f.logo_url} onChange={(v) => set("logo_url", v)} label="لوگو" aspect="aspect-square" /></Field>
        <Field label="توضیحات (صفحهٔ برند و سئو)" className="md:col-span-2"><textarea className="input h-28 py-2 leading-7" value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={5000} /></Field>
        <Toggle checked={f.is_active} onChange={(v) => set("is_active", v)} label="فعال (نمایش در فروشگاه)" />
      </div>
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy || f.name.trim().length < 2} onClick={save}>{busy ? <Spinner /> : "ذخیره"}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}
