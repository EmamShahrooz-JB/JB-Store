"use client";
import { useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ErrorLine, Field, Loading, Modal, PageHeader, Panel, Toggle, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDigits } from "@/lib/format";

type Cat = { id: number; slug: string; name: string; description: string | null; sort_order: number; is_active: boolean; post_count: number };
type Author = { id: number; slug: string; name: string; bio: string | null; avatar_url: string | null; is_active: boolean; post_count: number };
type Edit = { kind: "cat"; row: Partial<Cat> } | { kind: "author"; row: Partial<Author> } | null;

export default function TaxonomyPage() {
  return <RequirePerm perm={["content.manage"]}><Taxonomy /></RequirePerm>;
}

function Taxonomy() {
  const { href } = useAdmin();
  const cats = useAdminData<Cat[]>("/admin/blog/categories");
  const authors = useAdminData<Author[]>("/admin/blog/authors");
  const [edit, setEdit] = useState<Edit>(null);
  return (
    <>
      <PageHeader back={href("/blog")} title="دسته‌ها و نویسندگان مجله" subtitle="دسته‌های غیرفعال در فروشگاه نمایش داده نمی‌شوند؛ مطالب آن‌ها حفظ می‌شود." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="دسته‌ها" icon="layers" actions={<button className="btn-primary h-9 text-xs" onClick={() => setEdit({ kind: "cat", row: { is_active: true, sort_order: 0 } })}><Icon name="plus" className="h-4 w-4" />دستهٔ جدید</button>}>
          {cats.error ? <ErrorLine text={cats.error} onRetry={cats.reload} /> : !cats.data ? <Loading /> : (
            <ul className="divide-y divide-ink-100">
              {cats.data.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{c.name} {!c.is_active && <span className="chip mr-1 bg-ink-100 text-ink-500">غیرفعال</span>}</p>
                    <p className="truncate text-xs text-ink-400"><span className="ltr">/blog/category/{c.slug}</span> · {faDigits(c.post_count)} مطلب منتشرشده · ترتیب {faDigits(c.sort_order)}</p>
                  </div>
                  <button className="btn-ghost h-8 px-2" onClick={() => setEdit({ kind: "cat", row: c })} aria-label={`ویرایش ${c.name}`}><Icon name="edit" className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="نویسندگان" icon="users" actions={<button className="btn-primary h-9 text-xs" onClick={() => setEdit({ kind: "author", row: { is_active: true } })}><Icon name="plus" className="h-4 w-4" />نویسندهٔ جدید</button>}>
          {authors.error ? <ErrorLine text={authors.error} onRetry={authors.reload} /> : !authors.data ? <Loading /> : !authors.data.length ? <p className="text-sm text-ink-400">نویسنده‌ای تعریف نشده؛ مطالب با نام «تیم JB Store» نمایش داده می‌شوند.</p> : (
            <ul className="divide-y divide-ink-100">
              {authors.data.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-3">
                  {a.avatar_url
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={a.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" />
                    : <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-100 font-black text-brand-700">{a.name.slice(0, 1)}</span>}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{a.name} {!a.is_active && <span className="chip mr-1 bg-ink-100 text-ink-500">غیرفعال</span>}</p>
                    <p className="truncate text-xs text-ink-400">{faDigits(a.post_count)} مطلب · {a.bio || "بدون معرفی"}</p>
                  </div>
                  <button className="btn-ghost h-8 px-2" onClick={() => setEdit({ kind: "author", row: a })} aria-label={`ویرایش ${a.name}`}><Icon name="edit" className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      {edit && <EditModal edit={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); cats.reload(); authors.reload(); }} />}
    </>
  );
}

function EditModal({ edit, onClose, onSaved }: { edit: NonNullable<Edit>; onClose: () => void; onSaved: () => void }) {
  const { run, busy } = useAction();
  const [r, setR] = useState<Record<string, unknown>>({ ...edit.row });
  const isCat = edit.kind === "cat";
  const s = (k: string) => (r[k] as string) || "";
  const save = async () => {
    const base = isCat ? "/admin/blog/categories" : "/admin/blog/authors";
    const body = isCat
      ? { name: s("name").trim(), slug: s("slug").trim() || null, description: s("description").trim() || null, sort_order: Number(r.sort_order) || 0, is_active: r.is_active !== false }
      : { name: s("name").trim(), slug: s("slug").trim() || null, bio: s("bio").trim() || null, avatar_url: s("avatar_url").trim() || null, is_active: r.is_active !== false };
    const ok = await run(() => api(r.id ? `${base}/${r.id}` : base, { method: r.id ? "PUT" : "POST", body }), "ذخیره شد.");
    if (ok) onSaved();
  };
  return (
    <Modal open onClose={onClose} title={`${r.id ? "ویرایش" : "افزودن"} ${isCat ? "دسته" : "نویسنده"}`}>
      <div className="grid gap-3">
        <Field label="نام *"><input className="input" value={s("name")} maxLength={80} onChange={(e) => setR({ ...r, name: e.target.value })} /></Field>
        <Field label="نامک" hint="خالی = ساخت خودکار از نام"><input className="input ltr text-sm" value={s("slug")} maxLength={80} onChange={(e) => setR({ ...r, slug: e.target.value })} /></Field>
        {isCat ? (
          <>
            <Field label="توضیح"><textarea className="input h-20 py-2 text-sm" value={s("description")} maxLength={400} onChange={(e) => setR({ ...r, description: e.target.value })} /></Field>
            <Field label="ترتیب نمایش"><input type="number" min={0} max={9999} className="input ltr" value={String(r.sort_order ?? 0)} onChange={(e) => setR({ ...r, sort_order: e.target.value })} /></Field>
          </>
        ) : (
          <>
            <Field label="معرفی کوتاه"><textarea className="input h-20 py-2 text-sm" value={s("bio")} maxLength={600} onChange={(e) => setR({ ...r, bio: e.target.value })} /></Field>
            <Field label="آدرس تصویر" hint="با / یا https شروع شود"><input className="input ltr text-sm" value={s("avatar_url")} maxLength={500} onChange={(e) => setR({ ...r, avatar_url: e.target.value })} /></Field>
          </>
        )}
        <Toggle checked={r.is_active !== false} onChange={(v) => setR({ ...r, is_active: v })} label="فعال" size="sm" />
      </div>
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy || s("name").trim().length < 2} onClick={save}>{busy ? <Spinner /> : "ذخیره"}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}
