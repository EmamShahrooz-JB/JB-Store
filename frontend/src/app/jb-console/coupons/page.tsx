"use client";
import { useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ConfirmAction, DataTable, ErrorLine, Field, Loading, Modal, PageHeader, Pager, Panel, Toggle, qs, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDate, faDigits, toLatinDigits, toman } from "@/lib/format";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { tehranParts, tehranToIso } from "@/lib/jalali";

type Coupon = { id: number; code: string; type: "percent" | "fixed"; value: string; max_discount: string | null; min_order_amount: string | null; starts_at: string | null;
  ends_at: string | null; usage_limit: number | null; per_user_limit: number | null; used_count: number; product_ids: number[] | null; category_ids: number[] | null;
  user_ids: number[] | null; is_active: boolean; is_public?: boolean; description: string | null };

export default function CouponsPage() {
  return <RequirePerm perm={["coupons.manage"]}><Coupons /></RequirePerm>;
}

function state(c: Coupon): [string, string] {
  const now = Date.now();
  if (!c.is_active) return ["غیرفعال", "bg-ink-100 text-ink-500"];
  if (c.ends_at && new Date(c.ends_at).getTime() < now) return ["منقضی", "bg-danger-50 text-danger-600"];
  if (c.starts_at && new Date(c.starts_at).getTime() > now) return ["زمان‌بندی‌شده", "bg-sky-50 text-sky-800"];
  if (c.usage_limit !== null && c.used_count >= c.usage_limit) return ["تمام‌شده", "bg-sun-100 text-sun-600"];
  return ["فعال", "bg-brand-50 text-brand-700"];
}

function Coupons() {
  const [page, setPage] = useState(1);
  const { data, meta, error, loading, reload } = useAdminData<Coupon[]>(`/admin/coupons${qs({ page })}`);
  const [edit, setEdit] = useState<Coupon | "new" | null>(null);
  const [off, setOff] = useState<Coupon | null>(null);
  const { run, busy } = useAction();
  const { href } = useAdmin();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="کدهای تخفیف" subtitle={<span>گیفت کارت‌ها در <a className="font-bold text-brand-700" href={href("/giftcards")}>صفحه گیفت کارت</a> مدیریت می‌شوند.</span>}
        actions={<button className="btn-primary h-10" onClick={() => setEdit("new")}><Icon name="plus" className="h-4 w-4" />کد تخفیف جدید</button>} />
      <Panel pad={false}>
        <DataTable rows={data || []} rowKey={(c) => c.id} empty="هنوز کد تخفیفی ساخته نشده است."
          cols={[
            { key: "code", label: "کد", render: (c) => <div><b className="ltr font-mono">{c.code}</b>{c.description && <div className="text-xs text-ink-400">{c.description}</div>}</div> },
            { key: "v", label: "مقدار", render: (c) => (c.type === "percent" ? <span>٪{faDigits(Number(c.value))}{c.max_discount && <span className="text-xs text-ink-400"> (سقف {toman(c.max_discount)})</span>}</span> : toman(c.value)) },
            { key: "min", label: "حداقل خرید", render: (c) => (c.min_order_amount && Number(c.min_order_amount) > 0 ? toman(c.min_order_amount) : "—") },
            { key: "use", label: "استفاده", render: (c) => <span>{faDigits(c.used_count)}{c.usage_limit !== null && ` / ${faDigits(c.usage_limit)}`}</span> },
            { key: "scope", label: "محدوده", render: (c) => <span className="text-xs">{[c.product_ids?.length && `${faDigits(c.product_ids.length)} محصول`, c.category_ids?.length && `${faDigits(c.category_ids.length)} دسته`, c.user_ids?.length && `${faDigits(c.user_ids.length)} کاربر`].filter(Boolean).join("، ") || "همه"}</span> },
            { key: "d", label: "اعتبار", render: (c) => <span className="text-xs text-ink-500">{c.starts_at ? faDate(c.starts_at) : "—"} تا {c.ends_at ? faDate(c.ends_at) : "نامحدود"}</span> },
            { key: "s", label: "وضعیت", render: (c) => { const [t, cls] = state(c); return <span className="flex flex-wrap gap-1"><span className={`chip ${cls}`}>{t}</span>{c.is_public && <span className="chip bg-mint-100 text-mint-600">عمومی</span>}</span>; } },
            { key: "a", label: "", render: (c) => (
              <div className="flex gap-1">
                <button className="btn-ghost h-8 w-8 p-0" aria-label="ویرایش" onClick={() => setEdit(c)}><Icon name="edit" className="h-4 w-4" /></button>
                {c.is_active && <button className="btn-ghost h-8 px-2 text-xs text-danger-600" onClick={() => setOff(c)}>غیرفعال</button>}
              </div>
            ) },
          ]} />
        <Pager meta={meta} onPage={setPage} />
      </Panel>
      {edit && <CouponDialog c={edit === "new" ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      <ConfirmAction open={!!off} onClose={() => setOff(null)} busy={busy} danger title={`غیرفعال‌سازی ${off?.code}`} text="این کد دیگر قابل استفاده نخواهد بود. سوابق استفاده حفظ می‌شود." confirmLabel="غیرفعال کن"
        onConfirm={async () => { if (off && (await run(() => api(`/admin/coupons/${off.id}/deactivate`, { method: "POST" }), "کد غیرفعال شد."))) { setOff(null); reload(); } }} />
    </>
  );
}

const ids = (v: string) => {
  const arr = toLatinDigits(v).split(/[\s,،]+/).map((x) => x.trim()).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return arr.length ? arr : null;
};
// Coupon validity is entered in Iran time (Jalali date + HH:mm), independent of the admin's device timezone.
const local = (iso: string | null) => (iso ? tehranParts(iso) : { date: "", time: "" });
const toIso = (date: string, time: string, fallback: string) => (date ? new Date(tehranToIso(date, /^\d{2}:\d{2}$/.test(time) ? time : fallback)).toISOString() : null);
const num = (v: string) => { const t = toLatinDigits(v).replace(/[,٬]/g, "").trim(); return t === "" ? null : t; };

function CouponDialog({ c, onClose, onDone }: { c: Coupon | null; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({
    code: c?.code || "", type: c?.type || "percent", value: c ? String(Number(c.value)) : "", max_discount: c?.max_discount || "", min_order_amount: c?.min_order_amount || "",
    start_date: local(c?.starts_at || null).date, start_time: local(c?.starts_at || null).time || "00:00",
    end_date: local(c?.ends_at || null).date, end_time: local(c?.ends_at || null).time || "23:59", usage_limit: c?.usage_limit ? String(c.usage_limit) : "",
    per_user_limit: c ? (c.per_user_limit ? String(c.per_user_limit) : "") : "1", product_ids: (c?.product_ids || []).join(", "), category_ids: (c?.category_ids || []).join(", "),
    user_ids: (c?.user_ids || []).join(", "), is_active: c?.is_active ?? true, is_public: c?.is_public ?? false, description: c?.description || "",
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const body = {
      code: f.code.trim(), type: f.type, value: num(f.value), max_discount: f.type === "percent" ? num(f.max_discount) : null, min_order_amount: num(f.min_order_amount),
      starts_at: toIso(f.start_date, f.start_time, "00:00"), ends_at: toIso(f.end_date, f.end_time, "23:59"),
      usage_limit: num(f.usage_limit) ? Number(num(f.usage_limit)) : null, per_user_limit: num(f.per_user_limit) ? Number(num(f.per_user_limit)) : null,
      product_ids: ids(f.product_ids), category_ids: ids(f.category_ids), user_ids: ids(f.user_ids), is_active: f.is_active, is_public: f.is_public, description: f.description || null,
    };
    if (await run(() => api(c ? `/admin/coupons/${c.id}` : "/admin/coupons", { method: c ? "PUT" : "POST", body }), "کد تخفیف ذخیره شد.")) onDone();
  };
  return (
    <Modal open onClose={onClose} title={c ? `ویرایش ${c.code}` : "کد تخفیف جدید"} wide>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="کد *" hint="حروف لاتین، عدد، - و _"><input className="input ltr font-mono uppercase" value={f.code} onChange={(e) => set("code", e.target.value.toUpperCase())} maxLength={40} /></Field>
        <Field label="نوع">
          <div className="grid grid-cols-2 gap-2">
            {(["percent", "fixed"] as const).map((t) => (
              <button key={t} type="button" onClick={() => set("type", t)} className={`h-11 rounded-xl border-2 text-sm font-bold ${f.type === t ? "border-brand-500 bg-brand-50 text-brand-800" : "border-ink-100 text-ink-500"}`}>
                {t === "percent" ? "درصدی" : "مبلغ ثابت"}
              </button>
            ))}
          </div>
        </Field>
        <Field label={f.type === "percent" ? "درصد تخفیف *" : "مبلغ تخفیف (تومان) *"}><input className="input ltr" inputMode="numeric" value={f.value} onChange={(e) => set("value", e.target.value)} /></Field>
        {f.type === "percent" ? <Field label="سقف تخفیف (تومان)"><input className="input ltr" inputMode="numeric" value={f.max_discount} onChange={(e) => set("max_discount", e.target.value)} /></Field> : <div />}
        <Field label="حداقل مبلغ سفارش (تومان)"><input className="input ltr" inputMode="numeric" value={f.min_order_amount} onChange={(e) => set("min_order_amount", e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="سقف کل استفاده" hint="خالی = نامحدود"><input className="input ltr" inputMode="numeric" value={f.usage_limit} onChange={(e) => set("usage_limit", e.target.value)} /></Field>
          <Field label="سقف هر کاربر"><input className="input ltr" inputMode="numeric" value={f.per_user_limit} onChange={(e) => set("per_user_limit", e.target.value)} /></Field>
        </div>
        <Field label="شروع اعتبار" hint="به وقت تهران — خالی = از همین حالا">
          <div className="flex gap-2"><JalaliDatePicker className="min-w-0 flex-1" ariaLabel="تاریخ شروع" placeholder="بدون محدودیت" value={f.start_date} onChange={(v) => set("start_date", v)} />
            <input type="time" aria-label="ساعت شروع" className="input ltr w-36 shrink-0" disabled={!f.start_date} value={f.start_time} onChange={(e) => set("start_time", e.target.value)} /></div>
        </Field>
        <Field label="پایان اعتبار" hint="به وقت تهران — خالی = نامحدود">
          <div className="flex gap-2"><JalaliDatePicker className="min-w-0 flex-1" ariaLabel="تاریخ پایان" placeholder="نامحدود" value={f.end_date} min={f.start_date || undefined} onChange={(v) => set("end_date", v)} />
            <input type="time" aria-label="ساعت پایان" className="input ltr w-36 shrink-0" disabled={!f.end_date} value={f.end_time} onChange={(e) => set("end_time", e.target.value)} /></div>
        </Field>
        <Field label="فقط برای محصولات (شناسه)" hint="با کاما جدا کنید؛ خالی = همه"><input className="input ltr" value={f.product_ids} onChange={(e) => set("product_ids", e.target.value)} /></Field>
        <Field label="فقط برای دسته‌ها (شناسه)"><input className="input ltr" value={f.category_ids} onChange={(e) => set("category_ids", e.target.value)} /></Field>
        <Field label="فقط برای کاربران (شناسه)"><input className="input ltr" value={f.user_ids} onChange={(e) => set("user_ids", e.target.value)} /></Field>
        <Field label={f.is_public ? "توضیح (به مشتری نمایش داده می‌شود)" : "توضیح داخلی"}><input className="input" value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={200} /></Field>
        <div className="flex flex-wrap items-center gap-6">
          <Toggle checked={f.is_active} onChange={(v) => set("is_active", v)} label="فعال" />
          <Toggle checked={f.is_public} onChange={(v) => set("is_public", v)} label="نمایش در صفحهٔ کدهای تخفیف" />
        </div>
        {f.is_public && ids(f.user_ids) && <p className="text-xs text-sun-700 md:col-span-2">کدهای مخصوص کاربران مشخص هرگز در صفحهٔ عمومی نمایش داده نمی‌شوند؛ فقط در حساب همان کاربران دیده می‌شوند.</p>}
      </div>
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy || f.code.length < 3 || !num(f.value)} onClick={save}>{busy ? <Spinner /> : "ذخیره"}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}
