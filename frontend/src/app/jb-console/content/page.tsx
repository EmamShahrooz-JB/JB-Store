"use client";
import { useEffect, useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { ErrorLine, Field, Loading, PageHeader, Panel, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { PAGE_INFO } from "@/lib/pages";

type Banner = { title: string; subtitle?: string; link?: string; image_url?: string };
type Contact = { phone?: string; email?: string; address?: string; hours?: string; telegram?: string; bale?: string };
type PageC = { title: string; body: string };
type Store = { banners: Banner[]; contact: Contact; pages: Record<string, PageC | string>; trust?: Record<string, string | null>; [k: string]: unknown };

const HINT_TEXT = "«## » تیتر، «### » زیرتیتر، «- » فهرست، «> » نکته، «**…**» پررنگ، «[متن](/آدرس)» لینک. پاراگراف‌ها را با خط خالی جدا کنید.";
const HINT_FAQ = "هر سؤال یک بلوک: خط اول سؤال، خطوط بعد پاسخ؛ بلوک‌ها را با یک خط خالی جدا کنید. «## » بالای چند بلوک = گروه.";
const PAGES: [string, string, string][] = PAGE_INFO.map((p) => [p.key, p.label, p.key === "faq" ? HINT_FAQ : HINT_TEXT]);
const GROUPS: [string, string][] = [["help", "راهنما"], ["legal", "قوانین"], ["about", "معرفی"]];
type Trust = { enamad_link?: string; enamad_image?: string; samandehi_link?: string; samandehi_image?: string; zarinpal_link?: string; business_name?: string; registration_no?: string };
type Site = { mode: "open" | "maintenance" | "closed"; message?: string | null; until?: string | null };

export default function ContentPage() {
  return <RequirePerm perm={["settings.manage"]}><Content /></RequirePerm>;
}

function Content() {
  const { data, error, loading, reload } = useAdminData<{ store: Store; site?: Site }>("/admin/settings");
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorLine text={error || "خطا"} onRetry={reload} />;
  return <Editor store={data.store} site={data.site || { mode: "open" }} onSaved={reload} />;
}

function Editor({ store, site, onSaved }: { store: Store; site: Site; onSaved: () => void }) {
  const [banners, setBanners] = useState<Banner[]>(store.banners || []);
  const [contact, setContact] = useState<Contact>(store.contact || {});
  const [pages, setPages] = useState<Record<string, PageC>>({});
  const [tab, setTab] = useState("guide");
  const [trust, setTrust] = useState<Trust>(Object.fromEntries(Object.entries(store.trust || {}).map(([k, v]) => [k, v || ""])) as Trust);
  const [loadedPages, setLoadedPages] = useState(false);
  const { run, busy } = useAction();

  // Prefill each page with what the store currently shows (owner override or built-in default).
  useEffect(() => {
    let alive = true;
    Promise.all(PAGES.map(([k]) => api<{ content: PageC | string }>(`/pages/${k}`).then((r) => [k, r.content] as const).catch(() => [k, ""] as const))).then((rows) => {
      if (!alive) return;
      const out: Record<string, PageC> = {};
      rows.forEach(([k, c]) => { out[k] = typeof c === "string" ? { title: PAGES.find((p) => p[0] === k)![1], body: c } : c; });
      setPages(out);
      setLoadedPages(true);
    });
    return () => { alive = false; };
  }, []);

  const save = async (patch: Partial<Store>, msg: string) => {
    // PUT replaces the whole "store" value, so always send every sub-key.
    const cleanTrust = Object.fromEntries(Object.entries({ ...(store.trust || {}) }).map(([k, v]) => [k, v || null]));
    const value = { ...store, banners, contact, pages: { ...(store.pages || {}) }, trust: cleanTrust, ...patch };
    if (await run(() => api("/admin/settings/store", { method: "PUT", body: { value } }), msg)) onSaved();
  };
  const cleanBanners = banners.map((b) => Object.fromEntries(Object.entries(b).filter(([, v]) => v && String(v).trim())) as Banner).filter((b) => b.title);
  const linkOk = (l?: string) => !l || l.startsWith("/") || /^https:\/\//.test(l);

  return (
    <>
      <PageHeader title="صفحات، بنرها و وضعیت فروشگاه" subtitle="تغییرات حداکثر ظرف ۲ دقیقه در فروشگاه نمایش داده می‌شود (کش صفحات)." />
      <SitePanel site={site} onSaved={onSaved} />
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="بنر صفحه اصلی" actions={<>
          <button className="btn-ghost h-9 text-xs" onClick={() => setBanners([...banners, { title: "" }])}><Icon name="plus" className="h-4 w-4" />افزودن</button>
          <button className="btn-primary h-9 text-xs" disabled={busy || !banners.every((b) => linkOk(b.link) && linkOk(b.image_url))} onClick={() => save({ banners: cleanBanners }, "بنرها ذخیره شد.")}>ذخیره</button>
        </>}>
          <p className="mb-3 text-xs leading-6 text-ink-500">اولین بنر در بخش بالای صفحه اصلی نمایش داده می‌شود. اگر بنری نباشد، متن پیش‌فرض نمایش داده می‌شود. لینک‌ها باید با «/» یا https شروع شوند.</p>
          {!banners.length && <p className="text-sm text-ink-400">بنری تعریف نشده است.</p>}
          <div className="space-y-3">
            {banners.map((b, i) => {
              const set = (p: Partial<Banner>) => setBanners(banners.map((x, j) => (j === i ? { ...x, ...p } : x)));
              return (
                <div key={i} className="rounded-xl border border-ink-100 p-3">
                  <div className="mb-2 flex items-center justify-between text-xs font-bold text-ink-500">
                    <span>بنر {i + 1}{i === 0 && " (نمایش در صفحه اصلی)"}</span>
                    <div className="flex gap-1">
                      {i > 0 && <button className="btn-ghost h-7 px-2" onClick={() => { const a = [...banners]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setBanners(a); }} aria-label="بالا">↑</button>}
                      <button className="btn-ghost h-7 px-2 text-danger-600" onClick={() => setBanners(banners.filter((_, j) => j !== i))} aria-label="حذف"><Icon name="trash" className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block text-xs text-ink-500">عنوان *<input className="input mt-1" placeholder="مثلاً: جشنواره یلدا" value={b.title} onChange={(e) => set({ title: e.target.value })} /></label>
                    <label className="block text-xs text-ink-500">لینک دکمه<input className={`input ltr mt-1 ${linkOk(b.link) ? "" : "border-danger-600"}`} placeholder="/products?category=..." value={b.link || ""} onChange={(e) => set({ link: e.target.value })} /></label>
                    <label className="block text-xs text-ink-500 sm:col-span-2">زیرعنوان<textarea className="input mt-1 h-16 py-2" placeholder="توضیح کوتاه زیر عنوان" value={b.subtitle || ""} onChange={(e) => set({ subtitle: e.target.value })} /></label>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel title="اطلاعات تماس" actions={<button className="btn-primary h-9 text-xs" disabled={busy} onClick={() => save({ contact }, "اطلاعات تماس ذخیره شد.")}>ذخیره</button>}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="تلفن"><input className="input ltr" value={contact.phone || ""} onChange={(e) => setContact({ ...contact, phone: e.target.value })} /></Field>
            <Field label="ایمیل"><input className="input ltr" type="email" value={contact.email || ""} onChange={(e) => setContact({ ...contact, email: e.target.value })} /></Field>
            <Field label="تلگرام (نام کاربری)"><input className="input ltr" value={contact.telegram || ""} onChange={(e) => setContact({ ...contact, telegram: e.target.value })} /></Field>
            <Field label="بله (نام کاربری)"><input className="input ltr" value={contact.bale || ""} onChange={(e) => setContact({ ...contact, bale: e.target.value })} /></Field>
            <Field label="ساعات پاسخگویی" className="sm:col-span-2"><input className="input" value={contact.hours || ""} onChange={(e) => setContact({ ...contact, hours: e.target.value })} /></Field>
            <Field label="آدرس" className="sm:col-span-2"><textarea className="input h-20 py-2" value={contact.address || ""} onChange={(e) => setContact({ ...contact, address: e.target.value })} /></Field>
          </div>
        </Panel>
      </div>

      <Panel title="نمادهای اعتماد و اطلاعات کسب‌وکار" className="mt-5" icon="badge" subtitle="فقط نشانی‌های رسمی enamad.ir، samandehi.ir و zarinpal.com پذیرفته می‌شود؛ کد HTML یا اسکریپت لازم نیست."
        actions={<button className="btn-primary h-9 text-xs" disabled={busy} onClick={() => save({ trust: Object.fromEntries(Object.entries(trust).map(([k, v]) => [k, (v || "").trim() || null])) }, "نمادها ذخیره شد.")}>ذخیره</button>}>
        <div className="grid gap-3 md:grid-cols-2">
          {([["business_name", "نام کسب‌وکار", "مثلاً: فروشگاه اینترنتی جی‌بی", false], ["registration_no", "شناسه/شماره ثبت", "", true],
            ["enamad_link", "لینک صفحهٔ اینماد", "https://trustseal.enamad.ir/?id=…&Code=…", true], ["enamad_image", "آدرس تصویر اینماد", "https://trustseal.enamad.ir/logo.aspx?id=…", true],
            ["samandehi_link", "لینک ساماندهی", "https://logo.samandehi.ir/Verify.aspx?id=…", true], ["samandehi_image", "آدرس تصویر ساماندهی", "https://logo.samandehi.ir/logo.aspx?id=…", true],
            ["zarinpal_link", "لینک صفحهٔ اعتماد زرین‌پال", "https://www.zarinpal.com/trustPage/…", true]] as [keyof Trust, string, string, boolean][]).map(([k, l, ph, ltr]) => (
            <Field key={k} label={l}><input className={`input text-sm ${ltr ? "ltr" : ""}`} placeholder={ph} value={trust[k] || ""} onChange={(e) => setTrust({ ...trust, [k]: e.target.value })} /></Field>
          ))}
        </div>
        <p className="mt-3 text-xs leading-6 text-ink-500">نمادهای تنظیم‌شده در صفحهٔ «مجوزها و نمادها»، پانویس و صفحهٔ «چرا JB Store» نمایش داده می‌شوند. تا وقتی نماد ثبت نشده، هیچ نمادی نمایش داده نمی‌شود.</p>
      </Panel>

      <Panel title="صفحات متنی" className="mt-5" actions={
        <button className="btn-primary h-9 text-xs" disabled={busy || !loadedPages || !pages[tab]?.title?.trim() || !pages[tab]?.body?.trim()}
          onClick={() => save({ pages: { ...(store.pages || {}), [tab]: pages[tab] } }, "صفحه ذخیره شد.")}>
          {busy ? <Spinner className="h-4 w-4" /> : "ذخیره این صفحه"}
        </button>}>
        <div className="mb-4 flex flex-wrap gap-1">
          <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
            {GROUPS.map(([g, gl]) => (
              <div key={g} className="flex flex-wrap items-center gap-1">
                <span className="ml-1 text-xs font-bold text-ink-400">{gl}:</span>
                {PAGE_INFO.filter((x) => x.group === g).map((x) => <button key={x.key} onClick={() => setTab(x.key)} className={`rounded-lg px-3 py-1.5 text-sm font-bold ${tab === x.key ? "bg-inverse text-on-inverse" : "bg-ink-50 text-ink-600 hover:bg-ink-100"}`}>{x.label}{store.pages?.[x.key] ? "" : " ·"}</button>)}
              </div>
            ))}
            <a className="btn-ghost mr-auto h-8 text-xs" href={`/${tab}`} target="_blank" rel="noreferrer"><Icon name="external" className="h-4 w-4" />مشاهده</a>
          </div>
          <p className="w-full text-xs text-ink-400">«·» یعنی متن پیش‌فرض فروشگاه نمایش داده می‌شود (متن‌های حقوقی پیش‌فرض باید توسط مشاور حقوقی بازبینی شوند).</p>
        </div>
        {!loadedPages ? <Loading /> : (
          <div className="grid gap-3">
            <Field label="عنوان"><input className="input" value={pages[tab]?.title || ""} onChange={(e) => setPages({ ...pages, [tab]: { ...pages[tab], title: e.target.value } })} /></Field>
            <Field label="متن" hint={PAGES.find((p) => p[0] === tab)?.[2]}>
              <textarea className="input h-96 py-3 leading-8" value={pages[tab]?.body || ""} onChange={(e) => setPages({ ...pages, [tab]: { ...pages[tab], body: e.target.value } })} />
            </Field>
          </div>
        )}
      </Panel>
    </>
  );
}

function toLocal(iso?: string | null) {
  return iso ? iso.slice(0, 16) : "";
}

function SitePanel({ site, onSaved }: { site: Site; onSaved: () => void }) {
  const [s, setS] = useState<Site>(site);
  const { run, busy } = useAction();
  const modes: [Site["mode"], string, string, string][] = [
    ["open", "باز", "فروشگاه عادی کار می‌کند", "bg-mint-100 text-mint-600"],
    ["maintenance", "به‌روزرسانی", "مشتریان صفحهٔ «در حال به‌روزرسانی» می‌بینند", "bg-sun-100 text-sun-700"],
    ["closed", "غیرفعال", "فروشگاه بسته و خرید مسدود است", "bg-danger-50 text-danger-600"],
  ];
  const save = () => run(() => api("/admin/settings/site", { method: "PUT", body: { value: { mode: s.mode, message: s.message?.trim() || null, until: s.mode === "maintenance" && s.until ? s.until : null } } }),
    s.mode === "open" ? "فروشگاه باز است." : "وضعیت فروشگاه به‌روزرسانی شد.").then((x) => x && onSaved());
  return (
    <Panel title="وضعیت فروشگاه" icon="server" className="mb-5" subtitle="کارکنان همیشه به فروشگاه و پنل دسترسی دارند؛ پرداخت و ثبت سفارش برای مشتریان در حالت غیر باز، در سمت سرور مسدود می‌شود."
      actions={<button className="btn-primary h-9 text-xs" disabled={busy} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : "اعمال"}</button>}>
      <div className="grid gap-3 md:grid-cols-3">
        {modes.map(([m, l, d, c]) => (
          <button key={m} onClick={() => setS({ ...s, mode: m })} aria-pressed={s.mode === m}
            className={`rounded-2xl border-2 p-4 text-right transition ${s.mode === m ? "border-brand-500 bg-brand-50/50" : "border-ink-100 hover:border-ink-200"}`}>
            <span className={`chip ${c}`}>{l}</span>
            <p className="mt-2 text-xs leading-6 text-ink-500">{d}</p>
          </button>
        ))}
      </div>
      {s.mode !== "open" && (
        <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_260px]">
          <Field label="پیام به مشتریان" hint="خالی = متن پیش‌فرض"><input className="input" maxLength={500} value={s.message || ""} onChange={(e) => setS({ ...s, message: e.target.value })} /></Field>
          {s.mode === "maintenance" && <Field label="بازگشایی خودکار (وقت تهران)" hint="پس از این زمان فروشگاه خودکار باز می‌شود"><input type="datetime-local" className="input ltr text-sm" value={toLocal(s.until)} onChange={(e) => setS({ ...s, until: e.target.value })} /></Field>}
        </div>
      )}
      {site.mode !== "open" && <p className="mt-3 rounded-xl bg-sun-100 p-3 text-xs font-bold text-sun-700">در حال حاضر فروشگاه برای مشتریان {site.mode === "maintenance" ? "در حالت به‌روزرسانی" : "غیرفعال"} است.</p>}
    </Panel>
  );
}
