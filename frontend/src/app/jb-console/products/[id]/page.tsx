"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ConfirmAction, ErrorLine, Field, Loading, Modal, PageHeader, Panel, Toggle, qs, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDigits, groupDigits, toLatinDigits, toman } from "@/lib/format";

type Variant = { id?: number | null; title: string; sku: string; provider_external_id: string; cost_price: string; fixed_price: string; stock: string; is_active: boolean };
type Form = {
  title: string; slug: string; category_id: string; brand_id: string; short_description: string; description: string; image_url: string; status: "active" | "inactive";
  is_visible: boolean; is_featured: boolean; fulfillment_type: "manual" | "provider"; provider_product_id: number | null; cost_price: string; cost_currency: string;
  profit_percent: string; extra_fee: string; fixed_price: string; compare_at_price: string; discount_percent: string; stock: string; allow_quantity: boolean;
  max_per_order: string; delivery_time: string; specs: { label: string; value: string }[]; required_fields: { key: string; label: string; required: boolean; type?: string; placeholder?: string }[]; variants: Variant[];
};
type Product = {
  id: number; title: string; slug: string; category_id: number | null; brand_id?: number | null; short_description: string | null; description: string | null; image_url: string | null; status: "active" | "inactive";
  is_visible: boolean; is_featured: boolean; fulfillment_type: "manual" | "provider"; provider_product_id: number | null; provider_external_id: string | null; cost_price: string | null;
  cost_currency: string; profit_percent: string | null; extra_fee: string | null; fixed_price: string | null; compare_at_price_manual: string | null; discount_percent_manual: string | null;
  stock: number | null; allow_quantity: boolean; max_per_order: number; delivery_time: string | null; specs: { label: string; value: string }[]; required_fields: { key: string; label: string; required: boolean; type?: string; placeholder?: string }[];
  variants: { id: number; title: string; sku: string | null; provider_external_id: string | null; cost_price: string | null; fixed_price: string | null; stock: number | null; is_active: boolean }[];
  images: { id: number; url: string; alt: string | null }[]; price: string | null; price_error: string | null; deleted: boolean; sales_count: number;
};
type Preview = { price: string | null; compare_at_price: string | null; discount_percent: number; unit_cost_toman: string | null; exchange_rate: string | null; error: string | null;
  variants: { price: string | null; error: string | null }[]; rates: Record<string, string>; config: Record<string, string> };

const EMPTY: Form = {
  title: "", slug: "", category_id: "", brand_id: "", short_description: "", description: "", image_url: "", status: "active", is_visible: true, is_featured: false,
  fulfillment_type: "manual", provider_product_id: null, cost_price: "", cost_currency: "USD", profit_percent: "", extra_fee: "0", fixed_price: "", compare_at_price: "",
  discount_percent: "", stock: "", allow_quantity: true, max_per_order: "10", delivery_time: "", specs: [], required_fields: [], variants: [],
};

const s = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const num = (v: string) => { const t = toLatinDigits(v).trim(); return t === "" ? null : t; };

function toForm(p: Product): Form {
  return {
    title: p.title, slug: p.slug, category_id: s(p.category_id), brand_id: s(p.brand_id ?? null), short_description: s(p.short_description), description: s(p.description), image_url: s(p.image_url),
    status: p.status, is_visible: p.is_visible, is_featured: p.is_featured, fulfillment_type: p.fulfillment_type, provider_product_id: p.provider_product_id,
    cost_price: s(p.cost_price), cost_currency: p.cost_currency || "USD", profit_percent: s(p.profit_percent), extra_fee: s(p.extra_fee) || "0", fixed_price: s(p.fixed_price),
    compare_at_price: s(p.compare_at_price_manual), discount_percent: s(p.discount_percent_manual), stock: s(p.stock), allow_quantity: p.allow_quantity,
    max_per_order: s(p.max_per_order), delivery_time: s(p.delivery_time), specs: (p.specs || []).map((x) => ({ label: x.label ?? (x as { key?: string }).key ?? "", value: x.value ?? "" })), required_fields: p.required_fields || [],
    variants: p.variants.map((v) => ({ id: v.id, title: v.title, sku: s(v.sku), provider_external_id: s(v.provider_external_id), cost_price: s(v.cost_price), fixed_price: s(v.fixed_price), stock: s(v.stock), is_active: v.is_active })),
  };
}

function toBody(f: Form) {
  return {
    title: f.title.trim(), slug: f.slug.trim() || null, category_id: f.category_id ? Number(f.category_id) : null, brand_id: f.brand_id ? Number(f.brand_id) : null, short_description: f.short_description || null,
    description: f.description || null, image_url: f.image_url || null, status: f.status, is_visible: f.is_visible, is_featured: f.is_featured,
    fulfillment_type: f.fulfillment_type, provider_product_id: f.fulfillment_type === "provider" ? f.provider_product_id : null,
    cost_price: num(f.cost_price), cost_currency: f.cost_currency.toUpperCase(), profit_percent: num(f.profit_percent), extra_fee: num(f.extra_fee) || "0",
    fixed_price: num(f.fixed_price), compare_at_price: num(f.compare_at_price), discount_percent: num(f.discount_percent),
    stock: num(f.stock) === null ? null : Number(num(f.stock)), allow_quantity: f.allow_quantity, max_per_order: Number(num(f.max_per_order) || 10),
    delivery_time: f.delivery_time || null, specs: f.specs.filter((x) => (x.label || "").trim()), required_fields: f.required_fields.filter((x) => (x.key || "").trim()),
    variants: f.variants.map((v) => ({ id: v.id || null, title: v.title, sku: v.sku || null, provider_external_id: v.provider_external_id || null,
      cost_price: num(v.cost_price), fixed_price: num(v.fixed_price), stock: num(v.stock) === null ? null : Number(num(v.stock)), is_active: v.is_active })),
  };
}

export default function ProductEditorPage() {
  return <RequirePerm perm={["products.manage"]}><Editor /></RequirePerm>;
}

function Editor() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === "new";
  const router = useRouter();
  const { href } = useAdmin();
  const { data: p, error, loading, reload } = useAdminData<Product>(isNew ? null : `/admin/products/${id}`);
  const { data: cats } = useAdminData<{ id: number; name: string; parent_id: number | null }[]>("/admin/categories");
  const { data: brands } = useAdminData<{ id: number; name: string; name_en: string | null; is_active: boolean; deleted: boolean }[]>("/admin/brands");
  const [f, setF] = useState<Form>(EMPTY);
  const [dirty, setDirty] = useState(false);
  const { run, busy } = useAction();
  const [del, setDel] = useState(false);
  const [pick, setPick] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const [providerLabel, setProviderLabel] = useState<string>("");

  useEffect(() => { if (p) { setF(toForm(p)); setProviderLabel(p.provider_external_id || ""); setDirty(false); } }, [p]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const up = <K extends keyof Form>(k: K, v: Form[K]) => { setF((x) => ({ ...x, [k]: v })); setDirty(true); };

  // Server-side price preview (debounced): the console never computes prices itself.
  const pricingKey = JSON.stringify([f.cost_price, f.cost_currency, f.profit_percent, f.extra_fee, f.fixed_price, f.compare_at_price, f.discount_percent, f.variants.map((v) => [v.cost_price, v.fixed_price])]);
  const pk = useRef("");
  useEffect(() => {
    if (pk.current === pricingKey) return;
    pk.current = pricingKey;
    const t = setTimeout(() => {
      const body = {
        cost_price: num(f.cost_price), cost_currency: (f.cost_currency || "USD").toUpperCase(), profit_percent: num(f.profit_percent), extra_fee: num(f.extra_fee) || "0",
        fixed_price: num(f.fixed_price), compare_at_price: num(f.compare_at_price), discount_percent: num(f.discount_percent),
        variants: f.variants.map((v) => ({ title: v.title || "-", cost_price: num(v.cost_price), fixed_price: num(v.fixed_price) })),
      };
      api<Preview>("/admin/products/price-preview", { body })
        .then((r) => { setPreview(r); setPreviewErr(null); })
        .catch((e: Error) => { setPreview(null); setPreviewErr(e.message); });
    }, 450);
    return () => clearTimeout(t);
  }, [pricingKey, f]);

  if (!isNew && loading && !p) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = toBody(f);
    const r = await run(() => api<Product>(isNew ? "/admin/products" : `/admin/products/${id}`, { method: isNew ? "POST" : "PUT", body }), "محصول ذخیره شد.");
    if (r) {
      setDirty(false);
      if (isNew) router.replace(href(`/products/${r.id}`));
      else reload();
    }
  };

  return (
    <form onSubmit={save}>
      <PageHeader back={href("/products")} title={isNew ? "محصول جدید" : f.title || "ویرایش محصول"}
        subtitle={!isNew && p ? <span>نامک: <span className="ltr">{p.slug}</span> · {faDigits(p.sales_count)} فروش{p.deleted && <b className="text-danger-600"> · حذف‌شده</b>}</span> : undefined}
        actions={<>
          {!isNew && p && !p.deleted && <a className="btn-outline h-10" href={`/product/${p.slug}`} target="_blank" rel="noreferrer"><Icon name="external" className="h-4 w-4" />مشاهده</a>}
          {!isNew && p && !p.deleted && <button type="button" className="btn-danger h-10" onClick={() => setDel(true)}><Icon name="trash" className="h-4 w-4" />حذف</button>}
          <button className="btn-primary h-10" disabled={busy || !f.title.trim() || p?.deleted}>{busy ? <Spinner /> : dirty || isNew ? "ذخیره تغییرات" : "ذخیره‌شده"}</button>
        </>} />

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Panel title="اطلاعات اصلی">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="عنوان *" className="md:col-span-2"><input className="input" value={f.title} onChange={(e) => up("title", e.target.value)} required minLength={2} maxLength={200} /></Field>
              <Field label="نامک (slug)" hint="خالی بگذارید تا خودکار ساخته شود."><input className="input ltr text-left" value={f.slug} onChange={(e) => up("slug", e.target.value)} maxLength={160} /></Field>
              <Field label="دسته‌بندی">
                <select className="input" value={f.category_id} onChange={(e) => up("category_id", e.target.value)}>
                  <option value="">بدون دسته</option>
                  {(cats || []).map((c) => <option key={c.id} value={c.id}>{c.parent_id ? "— " : ""}{c.name}</option>)}
                </select>
              </Field>
              <Field label="برند" hint="برندها در بخش «برندها» تعریف می‌شوند.">
                <select className="input" value={f.brand_id} onChange={(e) => up("brand_id", e.target.value)}>
                  <option value="">بدون برند</option>
                  {(brands || []).filter((b) => !b.deleted || String(b.id) === f.brand_id).map((b) => <option key={b.id} value={b.id}>{b.name}{b.name_en ? ` (${b.name_en})` : ""}{!b.is_active ? " — غیرفعال" : ""}</option>)}
                </select>
              </Field>
              <Field label="توضیح کوتاه" className="md:col-span-2"><input className="input" value={f.short_description} onChange={(e) => up("short_description", e.target.value)} maxLength={300} /></Field>
              <Field label="توضیحات کامل" hint="از Markdown ساده (## تیتر، - فهرست) پشتیبانی می‌شود." className="md:col-span-2">
                <textarea className="input h-40 py-2 leading-7" value={f.description} onChange={(e) => up("description", e.target.value)} />
              </Field>
              <Field label="زمان تحویل" hint="مثال: فوری، ۱ تا ۳ ساعت"><input className="input" value={f.delivery_time} onChange={(e) => up("delivery_time", e.target.value)} maxLength={80} /></Field>
              <Field label="آدرس تصویر اصلی" hint="یا در بخش تصاویر آپلود کنید."><input className="input ltr text-left" value={f.image_url} onChange={(e) => up("image_url", e.target.value)} maxLength={500} /></Field>
            </div>
          </Panel>

          <Panel title="قیمت‌گذاری">
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="بهای خرید (ارزی)"><input className="input ltr text-left" inputMode="decimal" value={f.cost_price} onChange={(e) => up("cost_price", e.target.value)} /></Field>
              <Field label="ارز"><input className="input ltr text-left uppercase" value={f.cost_currency} onChange={(e) => up("cost_currency", e.target.value.toUpperCase())} maxLength={5} /></Field>
              <Field label="درصد سود" hint={`خالی = پیش‌فرض (${faDigits(preview?.config?.default_profit_percent || "")}٪)`}><input className="input ltr text-left" inputMode="decimal" value={f.profit_percent} onChange={(e) => up("profit_percent", e.target.value)} /></Field>
              <Field label="کارمزد ثابت (تومان)"><input className="input ltr text-left" inputMode="numeric" value={f.extra_fee} onChange={(e) => up("extra_fee", e.target.value)} /></Field>
              <Field label="قیمت ثابت (تومان)" hint="اگر پر شود، محاسبه خودکار نادیده گرفته می‌شود."><input className="input ltr text-left" inputMode="numeric" value={f.fixed_price} onChange={(e) => up("fixed_price", e.target.value)} /></Field>
              <Field label="درصد تخفیف"><input className="input ltr text-left" inputMode="decimal" value={f.discount_percent} onChange={(e) => up("discount_percent", e.target.value)} /></Field>
              <Field label="قیمت قبل از تخفیف (دستی)" hint="فقط برای نمایش؛ وقتی درصد تخفیف خالی است."><input className="input ltr text-left" inputMode="numeric" value={f.compare_at_price} onChange={(e) => up("compare_at_price", e.target.value)} /></Field>
            </div>
            <div className={`mt-4 rounded-2xl p-4 ${preview?.error || previewErr ? "bg-danger-50" : "on-dark bg-night-950 text-white"}`}>
              {previewErr ? <span className="text-sm text-danger-600">مقادیر قیمت نامعتبر است: {previewErr}</span> : !preview ? <span className="text-sm text-ink-400">در حال محاسبه…</span> : preview.error ? <span className="text-sm text-danger-600">{preview.error}</span> : (
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <div className="text-xs text-ink-300">قیمت فروش (محاسبه سرور)</div>
                    <div className="text-2xl font-black">{toman(preview.price)} {preview.discount_percent > 0 && <span className="chip mr-2 bg-danger-solid text-white">٪{faDigits(preview.discount_percent)}</span>}</div>
                    {preview.compare_at_price && <div className="text-xs text-ink-400 line-through">{toman(preview.compare_at_price)}</div>}
                  </div>
                  <div className="text-left text-xs leading-6 text-ink-300">
                    {preview.exchange_rate && <div>نرخ {f.cost_currency}: {groupDigits(preview.exchange_rate)} تومان</div>}
                    <div>بها: {toman(preview.unit_cost_toman)}</div>
                  </div>
                </div>
              )}
            </div>
          </Panel>

          <Panel title="انواع (Variants)" actions={<button type="button" className="btn-ghost h-8 text-xs" onClick={() => up("variants", [...f.variants, { title: "", sku: "", provider_external_id: "", cost_price: "", fixed_price: "", stock: "", is_active: true }])}><Icon name="plus" className="h-4 w-4" />افزودن</button>}>
            {!f.variants.length ? <p className="text-sm text-ink-400">این محصول نوع ندارد. برای مدل‌های مختلف (مثلاً ۱ ماهه / ۳ ماهه) نوع اضافه کنید.</p> : (
              <div className="space-y-3">
                {f.variants.map((v, i) => {
                  const set = (patch: Partial<Variant>) => up("variants", f.variants.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                  const pv = preview?.variants?.[i];
                  return (
                    <div key={v.id || `n${i}`} className={`grid gap-2 rounded-xl border p-3 md:grid-cols-12 ${v.is_active ? "border-ink-100" : "border-dashed border-ink-200 opacity-60"}`}>
                      <input className="input md:col-span-3" aria-label="عنوان تنوع" placeholder="عنوان *" value={v.title} onChange={(e) => set({ title: e.target.value })} required />
                      <input className="input ltr md:col-span-2" aria-label="بها (ارزی)" placeholder="بها (ارزی)" value={v.cost_price} onChange={(e) => set({ cost_price: e.target.value })} />
                      <input className="input ltr md:col-span-2" aria-label="قیمت ثابت" placeholder="قیمت ثابت" value={v.fixed_price} onChange={(e) => set({ fixed_price: e.target.value })} />
                      <input className="input ltr md:col-span-1" aria-label="موجودی" placeholder="موجودی" value={v.stock} onChange={(e) => set({ stock: e.target.value })} />
                      <input className="input ltr md:col-span-2" aria-label="شناسه تأمین‌کننده" placeholder="شناسه تأمین‌کننده" value={v.provider_external_id} onChange={(e) => set({ provider_external_id: e.target.value })} />
                      <div className="flex items-center justify-between gap-2 md:col-span-2">
                        <span className="text-xs font-bold">{pv?.error ? <span className="text-danger-600" title={pv.error}>خطا</span> : pv?.price ? toman(pv.price, false) : "—"}</span>
                        <Toggle checked={v.is_active} onChange={(x) => set({ is_active: x })} label="" ariaLabel="فعال بودن این گزینه" />
                        {!v.id && <button type="button" className="text-danger-600" aria-label="حذف" onClick={() => up("variants", f.variants.filter((_, j) => j !== i))}><Icon name="trash" className="h-4 w-4" /></button>}
                      </div>
                    </div>
                  );
                })}
                <p className="text-xs text-ink-400">انواع ذخیره‌شده حذف نمی‌شوند (به سفارش‌های گذشته ارجاع دارند)؛ آن‌ها را غیرفعال کنید.</p>
              </div>
            )}
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="مشخصات" actions={<button type="button" className="btn-ghost h-8 text-xs" onClick={() => up("specs", [...f.specs, { label: "", value: "" }])}><Icon name="plus" className="h-4 w-4" />افزودن</button>}>
              {!f.specs.length ? <p className="text-sm text-ink-400">مثال: منطقه = آمریکا</p> : f.specs.map((x, i) => (
                <div key={i} className="mb-2 flex gap-2">
                  <input className="input" aria-label="عنوان" placeholder="عنوان" value={x.label} onChange={(e) => up("specs", f.specs.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} />
                  <input className="input" aria-label="مقدار" placeholder="مقدار" value={x.value} onChange={(e) => up("specs", f.specs.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} />
                  <button type="button" className="text-danger-600" aria-label="حذف" onClick={() => up("specs", f.specs.filter((_, j) => j !== i))}><Icon name="trash" className="h-4 w-4" /></button>
                </div>
              ))}
            </Panel>
            <Panel title="اطلاعات موردنیاز از مشتری" actions={<button type="button" className="btn-ghost h-8 text-xs" onClick={() => up("required_fields", [...f.required_fields, { key: "", label: "", required: true, type: "text" }])}><Icon name="plus" className="h-4 w-4" />افزودن</button>}>
              {!f.required_fields.length ? <p className="text-sm text-ink-400">مثال: email = ایمیل حساب</p> : f.required_fields.map((x, i) => (
                <div key={i} className="mb-2 flex items-center gap-2">
                  <input className="input ltr w-28" aria-label="کلید فیلد" placeholder="key" value={x.key} onChange={(e) => up("required_fields", f.required_fields.map((y, j) => (j === i ? { ...y, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") } : y)))} />
                  <input className="input" aria-label="برچسب" placeholder="برچسب" value={x.label} onChange={(e) => up("required_fields", f.required_fields.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} />
                  <select aria-label="نوع فیلد" className="input h-11 w-24 text-xs" value={x.type || "text"} onChange={(e) => up("required_fields", f.required_fields.map((y, j) => (j === i ? { ...y, type: e.target.value } : y)))}>
                    <option value="text">متن</option><option value="email">ایمیل</option><option value="url">لینک</option><option value="tel">تلفن</option><option value="number">عدد</option>
                  </select>
                  <Toggle checked={x.required} onChange={(v) => up("required_fields", f.required_fields.map((y, j) => (j === i ? { ...y, required: v } : y)))} label="الزامی" />
                  <button type="button" className="text-danger-600" aria-label="حذف" onClick={() => up("required_fields", f.required_fields.filter((_, j) => j !== i))}><Icon name="trash" className="h-4 w-4" /></button>
                </div>
              ))}
            </Panel>
          </div>
        </div>

        <div className="space-y-5">
          <Panel title="وضعیت انتشار">
            <div className="space-y-3">
              <Toggle checked={f.status === "active"} onChange={(v) => up("status", v ? "active" : "inactive")} label="فعال (قابل خرید)" />
              <Toggle checked={f.is_visible} onChange={(v) => up("is_visible", v)} label="نمایش در فروشگاه" />
              <Toggle checked={f.is_featured} onChange={(v) => up("is_featured", v)} label="محصول ویژه" />
            </div>
          </Panel>
          <Panel title="تأمین و موجودی">
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {(["manual", "provider"] as const).map((t) => (
                  <button key={t} type="button" onClick={() => up("fulfillment_type", t)}
                    className={`rounded-xl border-2 p-2.5 text-sm font-bold ${f.fulfillment_type === t ? "border-brand-500 bg-brand-50 text-brand-800" : "border-ink-100 text-ink-500"}`}>
                    {t === "manual" ? "تحویل دستی" : "تأمین‌کننده"}
                  </button>
                ))}
              </div>
              {f.fulfillment_type === "provider" && (
                <div className="rounded-xl bg-ink-50 p-3 text-sm">
                  <div className="text-xs text-ink-500">محصول تأمین‌کننده</div>
                  <div className="ltr mt-1 font-bold">{providerLabel || (f.provider_product_id ? `#${f.provider_product_id}` : "انتخاب نشده")}</div>
                  <button type="button" className="btn-outline mt-2 h-8 w-full text-xs" onClick={() => setPick(true)}>انتخاب از فهرست تأمین‌کننده</button>
                </div>
              )}
              <Field label="موجودی" hint="خالی = نامحدود (یا طبق موجودی تأمین‌کننده)"><input className="input ltr text-left" inputMode="numeric" value={f.stock} onChange={(e) => up("stock", e.target.value)} /></Field>
              <Toggle checked={f.allow_quantity} onChange={(v) => up("allow_quantity", v)} label="امکان خرید چندتایی" />
              <Field label="حداکثر تعداد در هر سفارش"><input className="input ltr text-left" inputMode="numeric" value={f.max_per_order} onChange={(e) => up("max_per_order", e.target.value)} /></Field>
            </div>
          </Panel>
          {!isNew && p && <Images product={p} onChanged={reload} />}
        </div>
      </div>

      <ConfirmAction open={del} onClose={() => setDel(false)} busy={busy} danger title="حذف محصول"
        text="محصول از فروشگاه حذف و غیرفعال می‌شود. سوابق سفارش‌ها حفظ می‌شود (حذف نرم)."
        confirmLabel="حذف محصول" onConfirm={async () => { if (await run(() => api(`/admin/products/${id}`, { method: "DELETE" }), "محصول حذف شد.")) router.replace(href("/products")); }} />
      {pick && <ProviderPicker onClose={() => setPick(false)} onPick={(pp) => { up("provider_product_id", pp.id); setProviderLabel(`${pp.external_id} · ${pp.title}`);
        if (pp.cost_price) { up("cost_price", pp.cost_price); up("cost_currency", pp.currency || "USD"); } setPick(false); }} />}
    </form>
  );
}

function Images({ product, onChanged }: { product: Product; onChanged: () => void }) {
  const { run, busy } = useAction();
  const ref = useRef<HTMLInputElement>(null);
  const upload = async (file: File) => {
    const fd = new FormData();
    fd.set("file", file);
    if (await run(() => api(`/admin/products/${product.id}/images`, { form: fd }), "تصویر آپلود شد.")) onChanged();
    if (ref.current) ref.current.value = "";
  };
  return (
    <Panel title="تصاویر" actions={<label className="btn-ghost h-8 cursor-pointer text-xs">{busy ? <Spinner className="h-4 w-4" /> : <Icon name="plus" className="h-4 w-4" />}آپلود
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>}>
      {!product.images.length ? <p className="text-sm text-ink-400">تصویری آپلود نشده است (PNG/JPEG/WebP).</p> : (
        <div className="grid grid-cols-3 gap-2">
          {product.images.map((im) => (
            <div key={im.id} className="group relative overflow-hidden rounded-xl border border-ink-100">
              <img src={im.url} alt={im.alt || ""} className="aspect-square w-full object-cover" />
              {product.image_url === im.url && <span className="chip absolute right-1 top-1 bg-brand-solid text-[10px] text-white">اصلی</span>}
              <button type="button" className="absolute bottom-1 left-1 grid h-7 w-7 place-items-center rounded-lg bg-surface/90 text-danger-600 opacity-0 transition group-hover:opacity-100" aria-label="حذف تصویر"
                onClick={async () => { if (await run(() => api(`/admin/products/${product.id}/images/${im.id}`, { method: "DELETE" }), "تصویر حذف شد.")) onChanged(); }}>
                <Icon name="trash" className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

type PP = { id: number; external_id: string; title: string; cost_price: string | null; currency: string | null; in_stock: boolean; synced_at: string | null };
function ProviderPicker({ onClose, onPick }: { onClose: () => void; onPick: (p: PP) => void }) {
  const { data: providers } = useAdminData<{ code: string; name: string; configured: boolean }[]>("/admin/providers");
  const [code, setCode] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => { if (!code && providers?.length) setCode(providers[0].code); }, [providers, code]);
  const { data: rows, loading } = useAdminData<PP[]>(code ? `/admin/providers/${code}/products${qs({ q, page_size: 50 })}` : null);
  return (
    <Modal open onClose={onClose} title="انتخاب محصول تأمین‌کننده" wide>
      <div className="flex flex-wrap gap-2">
        <select aria-label="تأمین‌کننده" className="input w-auto" value={code} onChange={(e) => setCode(e.target.value)}>
          {(providers || []).map((p) => <option key={p.code} value={p.code}>{p.name}{p.configured ? "" : " (پیکربندی نشده)"}</option>)}
        </select>
        <input aria-label="جست‌وجوی عنوان" className="input flex-1" placeholder="جست‌وجوی عنوان" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="mt-3 max-h-96 overflow-y-auto">
        {loading ? <div className="py-8 text-center"><Spinner /></div> : !rows?.length ? (
          <p className="py-8 text-center text-sm text-ink-400">محصولی یافت نشد. ابتدا از صفحه «تأمین‌کنندگان» همگام‌سازی کنید.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" className="flex w-full items-center justify-between gap-2 px-2 py-2.5 text-right text-sm hover:bg-ink-50" onClick={() => onPick(r)}>
                  <span><b>{r.title}</b> <span className="ltr text-xs text-ink-400">{r.external_id}</span></span>
                  <span className="ltr text-xs">{r.cost_price ? `${r.cost_price} ${r.currency || ""}` : "—"} {!r.in_stock && <span className="text-danger-600">ناموجود</span>}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
