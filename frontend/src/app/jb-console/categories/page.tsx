"use client";
import { useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { ConfirmAction, ErrorLine, Field, Loading, Modal, PageHeader, Panel, Toggle, Yes, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDigits } from "@/lib/format";

type Cat = { id: number; name: string; slug: string; description: string | null; icon: string | null; parent_id: number | null; sort_order: number; is_active: boolean };
type FormT = { name: string; slug: string; description: string; icon: string; parent_id: string; sort_order: string; is_active: boolean };

export default function CategoriesPage() {
  return <RequirePerm perm={["products.manage"]}><Categories /></RequirePerm>;
}

function Categories() {
  const { data, error, loading, reload } = useAdminData<Cat[]>("/admin/categories");
  const [edit, setEdit] = useState<Cat | "new" | null>(null);
  const [del, setDel] = useState<Cat | null>(null);
  const { run, busy } = useAction();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  const cats = data || [];
  const roots = cats.filter((c) => !c.parent_id);
  const children = (id: number) => cats.filter((c) => c.parent_id === id);

  const row = (c: Cat, depth = 0) => (
    <li key={c.id}>
      <div className="flex items-center gap-3 px-5 py-3" style={{ paddingRight: 20 + depth * 28 }}>
        {depth > 0 && <span className="text-ink-300">└</span>}
        <div className="flex-1"><b>{c.name}</b> <span className="ltr text-xs text-ink-400">/{c.slug}</span></div>
        <span className="text-xs text-ink-400">ترتیب {faDigits(c.sort_order)}</span>
        <Yes v={c.is_active} />
        <button className="btn-ghost h-8 w-8 p-0" aria-label="ویرایش" onClick={() => setEdit(c)}><Icon name="edit" className="h-4 w-4" /></button>
        <button className="btn-ghost h-8 w-8 p-0 text-danger-600" aria-label="حذف" onClick={() => setDel(c)}><Icon name="trash" className="h-4 w-4" /></button>
      </div>
      {children(c.id).length > 0 && <ul className="divide-y divide-ink-50">{children(c.id).map((ch) => row(ch, depth + 1))}</ul>}
    </li>
  );

  return (
    <>
      <PageHeader title="دسته‌بندی‌ها" actions={<button className="btn-primary h-10" onClick={() => setEdit("new")}><Icon name="plus" className="h-4 w-4" />دسته جدید</button>} />
      <Panel pad={false}>{!cats.length ? <p className="p-8 text-center text-sm text-ink-400">دسته‌ای ثبت نشده است.</p> : <ul className="divide-y divide-ink-100">{roots.map((c) => row(c))}</ul>}</Panel>
      {edit && <CatDialog cat={edit === "new" ? null : edit} cats={cats} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      <ConfirmAction open={!!del} onClose={() => setDel(null)} busy={busy} danger title={`حذف «${del?.name}»`}
        text="دسته غیرفعال و از فروشگاه پنهان می‌شود (حذف نرم). محصولات این دسته حذف نمی‌شوند." confirmLabel="حذف"
        onConfirm={async () => { if (del && (await run(() => api(`/admin/categories/${del.id}`, { method: "DELETE" }), "دسته حذف شد."))) { setDel(null); reload(); } }} />
    </>
  );
}

function CatDialog({ cat, cats, onClose, onDone }: { cat: Cat | null; cats: Cat[]; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState<FormT>({
    name: cat?.name || "", slug: cat?.slug || "", description: cat?.description || "", icon: cat?.icon || "",
    parent_id: cat?.parent_id ? String(cat.parent_id) : "", sort_order: String(cat?.sort_order ?? 0), is_active: cat?.is_active ?? true,
  });
  const save = async () => {
    const body = { name: f.name.trim(), slug: f.slug.trim() || null, description: f.description || null, icon: f.icon || null,
      parent_id: f.parent_id ? Number(f.parent_id) : null, sort_order: Number(f.sort_order) || 0, is_active: f.is_active };
    if (await run(() => api(cat ? `/admin/categories/${cat.id}` : "/admin/categories", { method: cat ? "PUT" : "POST", body }), "ذخیره شد.")) onDone();
  };
  return (
    <Modal open onClose={onClose} title={cat ? "ویرایش دسته" : "دسته جدید"}>
      <div className="grid gap-3">
        <Field label="نام *"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="نامک" hint="خالی = خودکار"><input className="input ltr text-left" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
        <Field label="دسته والد">
          <select className="input" value={f.parent_id} onChange={(e) => setF({ ...f, parent_id: e.target.value })}>
            <option value="">— (دسته اصلی)</option>
            {cats.filter((c) => c.id !== cat?.id && !c.parent_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="توضیحات"><textarea className="input h-20 py-2" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="ترتیب نمایش"><input className="input ltr" inputMode="numeric" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: e.target.value })} /></Field>
          <Field label="آیکن" hint="نمادهای Material مانند gaming، music، video، gift، education، software؛ دسته‌های شناخته‌شده براساس نام انتخاب می‌شوند."><input className="input ltr" value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })} /></Field>
        </div>
        <Toggle checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label="فعال" />
      </div>
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy || f.name.trim().length < 2} onClick={save}>{busy ? <Spinner /> : "ذخیره"}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}
