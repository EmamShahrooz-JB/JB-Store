"use client";
import { useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { ConfirmAction, DataTable, ErrorLine, Field, Loading, Modal, PageHeader, Panel, Toggle, qs, useAction, useAdminData } from "@/components/admin/kit";
import { MediaInput } from "@/components/admin/MediaInput";
import { ProductPicker } from "@/components/admin/ProductPicker";
import { Icon } from "@/components/Icon";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { ACCENTS } from "@/lib/promo";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, toLatinDigits } from "@/lib/format";
import { tehranParts, tehranToIso } from "@/lib/jalali";

type Campaign = {
  id: number; slug: string; title: string; subtitle: string | null; description: string | null; banner_url: string | null; accent: string;
  starts_at: string | null; ends_at: string | null; state: "live" | "upcoming" | "ended" | "inactive"; coupon_code: string | null;
  product_ids: number[]; category_ids: number[]; show_on_home: boolean; is_active: boolean; sort_order: number; deleted: boolean;
};
const STATE: Record<Campaign["state"], [string, string]> = {
  live: ["در جریان", "bg-mint-100 text-mint-600"], upcoming: ["زمان‌بندی‌شده", "bg-sky-50 text-sky-800"], ended: ["پایان‌یافته", "bg-ink-100 text-ink-500"], inactive: ["غیرفعال", "bg-ink-100 text-ink-500"],
};

export default function CampaignsAdminPage() {
  return <RequirePerm perm={["coupons.manage"]}><Campaigns /></RequirePerm>;
}

function Campaigns() {
  const [showDeleted, setShowDeleted] = useState(false);
  const { data, error, loading, reload } = useAdminData<Campaign[]>(`/admin/campaigns${qs({ deleted: showDeleted || undefined })}`);
  const [edit, setEdit] = useState<Campaign | "new" | null>(null);
  const [del, setDel] = useState<Campaign | null>(null);
  const { run, busy } = useAction();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="کمپین‌ها و جشنواره‌ها" subtitle="مجموعه‌ای از محصولات/دسته‌ها با زمان شروع و پایان و کد تخفیف اختیاری. قیمت محصولات تغییر نمی‌کند؛ تخفیف از طریق کد یا قیمت خود محصول اعمال می‌شود."
        actions={<button className="btn-primary h-10" onClick={() => setEdit("new")}><Icon name="plus" className="h-4 w-4" />کمپین جدید</button>} />
      <Panel pad={false} actions={<Toggle size="sm" checked={showDeleted} onChange={setShowDeleted} label="فقط حذف‌شده‌ها" />}>
        <DataTable rows={data || []} rowKey={(c) => c.id} empty="هنوز کمپینی ساخته نشده است."
          cols={[
            { key: "t", label: "عنوان", render: (c) => (
              <div className="flex items-center gap-3">
                <span className={`h-9 w-9 shrink-0 rounded-xl bg-gradient-to-br ${(ACCENTS[c.accent] || ACCENTS.brand).bg}`} />
                <div className="min-w-0"><b>{c.title}</b><div className="ltr text-xs text-ink-400">/campaigns/{c.slug}</div></div>
              </div>
            ) },
            { key: "w", label: "بازهٔ زمانی", render: (c) => <span className="text-xs text-ink-500">{c.starts_at ? faDateTime(c.starts_at) : "از همین حالا"}<br />{c.ends_at ? `تا ${faDateTime(c.ends_at)}` : "بدون پایان"}</span> },
            { key: "p", label: "محتوا", render: (c) => <span className="text-xs">{[c.product_ids.length && `${faDigits(c.product_ids.length)} محصول`, c.category_ids.length && `${faDigits(c.category_ids.length)} دسته`].filter(Boolean).join("، ")}</span> },
            { key: "cp", label: "کد", render: (c) => c.coupon_code ? <code className="ltr text-xs font-bold">{c.coupon_code}</code> : "—" },
            { key: "s", label: "وضعیت", render: (c) => c.deleted ? <span className="chip bg-danger-50 text-danger-600">حذف‌شده</span> : (
              <span className="flex flex-wrap gap-1"><span className={`chip ${STATE[c.state][1]}`}>{STATE[c.state][0]}</span>{c.show_on_home && c.state !== "ended" && <span className="chip bg-brand-50 text-brand-700">صفحهٔ اصلی</span>}</span>
            ) },
            { key: "a", label: "", render: (c) => c.deleted ? (
              <button className="btn-ghost h-8 px-2 text-xs" disabled={busy} onClick={async () => { if (await run(() => api(`/admin/campaigns/${c.id}/restore`, { method: "POST" }), "کمپین بازیابی شد.")) reload(); }}>بازیابی</button>
            ) : (
              <div className="flex gap-1">
                <a className="btn-ghost h-8 w-8 p-0" aria-label="مشاهده" href={`/campaigns/${encodeURIComponent(c.slug)}`} target="_blank" rel="noreferrer"><Icon name="eye" className="h-4 w-4" /></a>
                <button className="btn-ghost h-8 w-8 p-0" aria-label="ویرایش" onClick={() => setEdit(c)}><Icon name="edit" className="h-4 w-4" /></button>
                <button className="btn-ghost h-8 w-8 p-0 text-danger-600" aria-label="حذف" onClick={() => setDel(c)}><Icon name="trash" className="h-4 w-4" /></button>
              </div>
            ) },
          ]} />
      </Panel>
      {edit && <CampaignDialog c={edit === "new" ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      <ConfirmAction open={!!del} onClose={() => setDel(null)} busy={busy} danger title={`حذف کمپین ${del?.title}`} confirmLabel="حذف"
        text="صفحهٔ کمپین از دسترس خارج می‌شود. حذف نرم است و قابل بازیابی." onConfirm={async () => {
          if (del && (await run(() => api(`/admin/campaigns/${del.id}`, { method: "DELETE" }), "کمپین حذف شد."))) { setDel(null); reload(); }
        }} />
    </>
  );
}

const parts = (iso: string | null) => (iso ? tehranParts(iso) : { date: "", time: "" });
const toIso = (date: string, time: string, fallback: string) => (date ? new Date(tehranToIso(date, /^\d{2}:\d{2}$/.test(time) ? time : fallback)).toISOString() : null);

function CampaignDialog({ c, onClose, onDone }: { c: Campaign | null; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const { data: cats } = useAdminData<{ id: number; name: string; parent_id: number | null }[]>("/admin/categories");
  const [f, setF] = useState({
    title: c?.title || "", slug: c?.slug || "", subtitle: c?.subtitle || "", description: c?.description || "", banner_url: c?.banner_url || "", accent: c?.accent || "brand",
    start_date: parts(c?.starts_at || null).date, start_time: parts(c?.starts_at || null).time || "00:00",
    end_date: parts(c?.ends_at || null).date, end_time: parts(c?.ends_at || null).time || "23:59",
    product_ids: c?.product_ids || [], category_ids: c?.category_ids || [], coupon_code: c?.coupon_code || "",
    show_on_home: c?.show_on_home ?? true, is_active: c?.is_active ?? true, sort_order: String(c?.sort_order ?? 0),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const body = {
      title: f.title.trim(), slug: f.slug.trim() || null, subtitle: f.subtitle.trim() || null, description: f.description.trim() || null, banner_url: f.banner_url.trim() || null,
      accent: f.accent, starts_at: toIso(f.start_date, f.start_time, "00:00"), ends_at: toIso(f.end_date, f.end_time, "23:59"),
      product_ids: f.product_ids, category_ids: f.category_ids, coupon_code: f.coupon_code.trim() || null, show_on_home: f.show_on_home, is_active: f.is_active,
      sort_order: Number(toLatinDigits(f.sort_order)) || 0,
    };
    if (await run(() => api(c ? `/admin/campaigns/${c.id}` : "/admin/campaigns", { method: c ? "PUT" : "POST", body }), "کمپین ذخیره شد.")) onDone();
  };
  return (
    <Modal open onClose={onClose} title={c ? `ویرایش ${c.title}` : "کمپین جدید"} wide>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="عنوان *" className="md:col-span-2"><input className="input" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={160} /></Field>
        <Field label="زیرعنوان"><input className="input" value={f.subtitle} onChange={(e) => set("subtitle", e.target.value)} maxLength={300} /></Field>
        <Field label="نامک (slug)" hint="خالی = ساخت خودکار"><input className="input ltr" value={f.slug} onChange={(e) => set("slug", e.target.value)} maxLength={80} /></Field>
        <Field label="شروع" hint="به وقت تهران — خالی = از همین حالا">
          <div className="flex gap-2"><JalaliDatePicker className="min-w-0 flex-1" ariaLabel="تاریخ شروع" placeholder="از همین حالا" value={f.start_date} onChange={(v) => set("start_date", v)} />
            <input type="time" aria-label="ساعت شروع" className="input ltr w-32 shrink-0" disabled={!f.start_date} value={f.start_time} onChange={(e) => set("start_time", e.target.value)} /></div>
        </Field>
        <Field label="پایان" hint="به وقت تهران — خالی = بدون پایان (شمارش معکوس نمایش داده نمی‌شود)">
          <div className="flex gap-2"><JalaliDatePicker className="min-w-0 flex-1" ariaLabel="تاریخ پایان" placeholder="بدون پایان" value={f.end_date} min={f.start_date || undefined} onChange={(v) => set("end_date", v)} />
            <input type="time" aria-label="ساعت پایان" className="input ltr w-32 shrink-0" disabled={!f.end_date} value={f.end_time} onChange={(e) => set("end_time", e.target.value)} /></div>
        </Field>
        <Field label="محصولات کمپین" hint="ترتیب فهرست = ترتیب نمایش" className="md:col-span-2"><ProductPicker value={f.product_ids} onChange={(v) => set("product_ids", v)} /></Field>
        <Field label="و/یا همهٔ محصولات این دسته‌ها" className="md:col-span-2">
          <div className="flex flex-wrap gap-2">
            {(cats || []).map((cat) => {
              const on = f.category_ids.includes(cat.id);
              return (
                <button key={cat.id} type="button" aria-pressed={on} onClick={() => set("category_ids", on ? f.category_ids.filter((x) => x !== cat.id) : [...f.category_ids, cat.id])}
                  className={`chip py-1.5 transition ${on ? "bg-brand-solid text-white" : "bg-ink-50 text-ink-600 hover:bg-brand-50"}`}>{cat.parent_id ? "— " : ""}{cat.name}</button>
              );
            })}
          </div>
        </Field>
        <Field label="کد تخفیف کمپین" hint="کد باید از قبل در «کدهای تخفیف» ساخته شده و مخصوص کاربران خاص نباشد"><input className="input ltr font-mono uppercase" value={f.coupon_code} onChange={(e) => set("coupon_code", e.target.value.toUpperCase())} maxLength={40} /></Field>
        <Field label="رنگ‌بندی">
          <div className="flex flex-wrap gap-2">
            {Object.entries(ACCENTS).map(([k, a]) => (
              <button key={k} type="button" aria-pressed={f.accent === k} aria-label={a.label} title={a.label} onClick={() => set("accent", k)}
                className={`h-10 w-10 rounded-xl bg-gradient-to-br ${a.bg} transition ${f.accent === k ? "ring-4 ring-brand-300 ring-offset-2" : "opacity-70 hover:opacity-100"}`} />
            ))}
          </div>
        </Field>
        <Field label="بنر (اختیاری)" className="md:col-span-2"><MediaInput value={f.banner_url} onChange={(v) => set("banner_url", v)} label="بنر" /></Field>
        <Field label="توضیحات صفحهٔ کمپین" hint="Markdown ساده: ## تیتر، - فهرست" className="md:col-span-2"><textarea className="input h-32 py-2 leading-7" value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={20000} /></Field>
        <Field label="ترتیب"><input className="input ltr" inputMode="numeric" value={f.sort_order} onChange={(e) => set("sort_order", e.target.value)} /></Field>
        <div className="flex flex-wrap items-end gap-6 pb-1">
          <Toggle checked={f.is_active} onChange={(v) => set("is_active", v)} label="فعال" />
          <Toggle checked={f.show_on_home} onChange={(v) => set("show_on_home", v)} label="نمایش در صفحهٔ اصلی" />
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy || f.title.trim().length < 3 || (!f.product_ids.length && !f.category_ids.length)} onClick={save}>{busy ? <Spinner /> : "ذخیره"}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}
