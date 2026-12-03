"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ErrorLine, Field, Loading, PageHeader, Panel, Toggle, qs, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { RichText, plainText } from "@/components/RichText";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDigits } from "@/lib/format";
import { STATE_FA } from "../page";

type Post = {
  id?: number; title: string; slug: string; excerpt: string; body: string; cover_url: string; video_url: string;
  category_id: number | null; author_id: number | null; status: "draft" | "published" | "archived"; published_at: string;
  is_featured: boolean; tags: string[]; product_ids: number[]; seo_title: string; seo_description: string; state?: string; views?: number;
};
type Opt = { id: number; name: string };
type Prod = { id: number; title: string; slug: string };

const EMPTY: Post = { title: "", slug: "", excerpt: "", body: "", cover_url: "", video_url: "", category_id: null, author_id: null, status: "draft", published_at: "", is_featured: false, tags: [], product_ids: [], seo_title: "", seo_description: "" };

/** ISO -> value for <input type="datetime-local"> in Tehran time. */
function toLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value || "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

const SNIPPETS: [string, string, string][] = [
  ["عنوان", "\n## عنوان بخش\n", "heading"], ["زیرعنوان", "\n### زیرعنوان\n", "type"], ["پررنگ", "**متن پررنگ**", "bold"],
  ["فهرست", "\n- مورد اول\n- مورد دوم\n", "list"], ["نکته", "\n> نکتهٔ مهم\n", "info"], ["لینک", "[متن لینک](/products)", "link"], ["جداکننده", "\n---\n", "minus"],
];

export default function PostEditorPage() {
  return <RequirePerm perm={["content.manage"]}><Editor /></RequirePerm>;
}

function Editor() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === "new";
  const router = useRouter();
  const { href } = useAdmin();
  const { run, busy } = useAction();
  const src = useAdminData<Post & { published_at: string | null }>(isNew ? null : `/admin/blog/posts/${id}`);
  const cats = useAdminData<Opt[]>("/admin/blog/categories");
  const authors = useAdminData<Opt[]>("/admin/blog/authors");
  const [p, setP] = useState<Post>(EMPTY);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [uploading, setUploading] = useState<"" | "cover" | "body">("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [prodQ, setProdQ] = useState("");
  const prodSearch = useAdminData<Prod[]>(prodQ.trim().length >= 2 ? `/products${qs({ q: prodQ.trim(), page_size: 6 })}` : null); // public catalog: content editors may lack products.manage
  const chosen = useAdminData<Prod[]>(p.product_ids.length ? `/products${qs({ ids: p.product_ids.join(","), page_size: 8 })}` : null);

  useEffect(() => {
    if (!src.data) return;
    const d = src.data;
    setP({ ...EMPTY, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v ?? (k in EMPTY && typeof (EMPTY as Record<string, unknown>)[k] === "string" ? "" : v)])), published_at: toLocal(d.published_at) } as Post);
    setDirty(false);
  }, [src.data]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const set = (patch: Partial<Post>) => { setP((x) => ({ ...x, ...patch })); setDirty(true); };
  const words = useMemo(() => plainText(p.body).split(/\s+/).filter(Boolean).length, [p.body]);
  const scheduled = p.status === "published" && p.published_at && new Date(p.published_at + ":00+03:30") > new Date();

  const insert = (text: string) => {
    const el = bodyRef.current;
    if (!el) return set({ body: p.body + text });
    const s = el.selectionStart, e = el.selectionEnd;
    const next = p.body.slice(0, s) + text + p.body.slice(e);
    set({ body: next });
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = s + text.length; });
  };
  const upload = async (file: File, target: "cover" | "body") => {
    const fd = new FormData(); fd.append("file", file);
    setUploading(target);
    const r = await run(() => api<{ url: string }>("/admin/blog/upload", { method: "POST", form: fd }), "تصویر بارگذاری شد.");
    setUploading("");
    if (!r) return;
    if (target === "cover") set({ cover_url: r.url }); else insert(`\n![${file.name.replace(/\.[a-z0-9]+$/i, "")}](${r.url})\n`);
  };
  const addTag = () => {
    const t = tagInput.trim().replace(/^#/, "");
    if (t && !p.tags.includes(t) && p.tags.length < 12) set({ tags: [...p.tags, t] });
    setTagInput("");
  };

  const save = async (status?: Post["status"]) => {
    const body = {
      ...p, status: status || p.status,
      slug: p.slug.trim() || null, excerpt: p.excerpt.trim() || null, cover_url: p.cover_url.trim() || null, video_url: p.video_url.trim() || null,
      seo_title: p.seo_title.trim() || null, seo_description: p.seo_description.trim() || null,
      published_at: p.published_at ? `${p.published_at}:00+03:30` : null,
    };
    delete (body as Partial<Post>).state; delete (body as Partial<Post>).views; delete (body as Partial<Post>).id;
    const msg = status === "published" ? "مطلب منتشر شد." : status === "draft" ? "پیش‌نویس ذخیره شد." : "تغییرات ذخیره شد.";
    const r = await run(() => api<Post & { id: number }>(isNew ? "/admin/blog/posts" : `/admin/blog/posts/${id}`, { method: isNew ? "POST" : "PUT", body }), msg);
    if (!r) return;
    setDirty(false);
    if (isNew) router.replace(href(`/blog/${r.id}`)); else src.reload();
  };

  if (!isNew && src.error) return <ErrorLine text={src.error} onRetry={src.reload} />;
  if (!isNew && !src.data) return <Loading />;
  const state = src.data?.state;

  return (
    <>
      <PageHeader back={href("/blog")} title={isNew ? "مطلب جدید" : p.title || "ویرایش مطلب"}
        subtitle={state ? <span className="inline-flex items-center gap-2"><span className={`chip ${STATE_FA[state]?.[1]}`}>{STATE_FA[state]?.[0]}</span>{typeof src.data?.views === "number" && <>{faDigits(src.data.views)} بازدید</>}</span> : "پس از ذخیره به‌صورت پیش‌نویس، می‌توانید منتشر یا زمان‌بندی کنید."}
        actions={<>
          {state === "published" && <a href={`/blog/${encodeURIComponent(src.data!.slug)}`} target="_blank" rel="noreferrer" className="btn-ghost h-10 text-sm"><Icon name="external" className="h-4 w-4" />مشاهده</a>}
          <button className="btn-outline h-10 text-sm" disabled={busy || p.title.trim().length < 3} onClick={() => save("draft")}>ذخیرهٔ پیش‌نویس</button>
          <button className="btn-primary h-10 text-sm" disabled={busy || p.title.trim().length < 3 || p.body.trim().length < 50} onClick={() => save("published")}
            title={p.body.trim().length < 50 ? "متن مطلب باید حداقل ۵۰ نویسه باشد" : undefined}>
            {busy ? <Spinner className="h-4 w-4" /> : <><Icon name="send" className="h-4 w-4" />{scheduled ? "زمان‌بندی انتشار" : state === "published" ? "به‌روزرسانی" : "انتشار"}</>}
          </button>
        </>} />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <Panel>
            <Field label="عنوان *"><input className="input text-lg font-bold" value={p.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} placeholder="مثلاً: راهنمای کامل خرید گیفت‌کارت اپل" /></Field>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <Field label="نامک (آدرس)" hint="خالی بماند تا از عنوان ساخته شود"><input className="input ltr text-sm" value={p.slug} maxLength={160} onChange={(e) => set({ slug: e.target.value })} placeholder="apple-gift-card-guide" /></Field>
              <Field label="خلاصه" hint="در کارت‌ها و نتایج جست‌وجو"><input className="input text-sm" value={p.excerpt} maxLength={500} onChange={(e) => set({ excerpt: e.target.value })} /></Field>
            </div>
          </Panel>

          <Panel title="متن مطلب" subtitle={`${faDigits(words)} واژه · حدود ${faDigits(Math.max(1, Math.round(words / 200)))} دقیقه مطالعه`}
            actions={<div className="flex rounded-xl bg-ink-50 p-1 text-xs font-bold">
              <button className={`rounded-lg px-3 py-1.5 ${!preview ? "bg-surface shadow" : "text-ink-500"}`} onClick={() => setPreview(false)}>نوشتن</button>
              <button className={`rounded-lg px-3 py-1.5 ${preview ? "bg-surface shadow" : "text-ink-500"}`} onClick={() => setPreview(true)}>پیش‌نمایش</button>
            </div>}>
            {preview ? (
              <div className="min-h-[24rem] rounded-2xl border border-ink-100 p-5">{p.body.trim() ? <RichText body={p.body} /> : <p className="text-ink-400">متنی برای پیش‌نمایش وجود ندارد.</p>}</div>
            ) : (
              <>
                <div className="mb-2 flex flex-wrap gap-1">
                  {SNIPPETS.map(([l, t]) => <button key={l} type="button" className="rounded-lg bg-ink-50 px-2.5 py-1.5 text-xs font-bold text-ink-600 hover:bg-brand-50 hover:text-brand-700" onClick={() => insert(t)}>{l}</button>)}
                  <label className="cursor-pointer rounded-lg bg-ink-50 px-2.5 py-1.5 text-xs font-bold text-ink-600 hover:bg-brand-50 hover:text-brand-700">
                    {uploading === "body" ? "در حال بارگذاری…" : "تصویر"}
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f, "body"); e.target.value = ""; }} />
                  </label>
                </div>
                <textarea ref={bodyRef} aria-label="متن مطلب" className="input min-h-[28rem] py-3 text-sm leading-8" value={p.body} onChange={(e) => set({ body: e.target.value })} dir="rtl"
                  placeholder={"## عنوان بخش\nمتن پاراگراف…\n\n- مورد فهرست\n> نکته"} />
                <p className="mt-2 text-xs leading-6 text-ink-400">قالب: <code>##</code> عنوان، <code>###</code> زیرعنوان، <code>-</code> فهرست، <code>&gt;</code> نکته، <code>**پررنگ**</code>، <code>[متن](/آدرس)</code>، <code>![توضیح](آدرس تصویر)</code>، <code>---</code> جداکننده. عنوان‌ها فهرست مطالب را می‌سازند.</p>
              </>
            )}
          </Panel>

          <Panel title="سئو" subtitle="اگر خالی بماند، از عنوان و خلاصه استفاده می‌شود.">
            <div className="grid gap-3">
              <Field label={`عنوان سئو (${faDigits(p.seo_title.length)}/۶۰)`}><input className="input text-sm" value={p.seo_title} maxLength={200} onChange={(e) => set({ seo_title: e.target.value })} /></Field>
              <Field label={`توضیحات متا (${faDigits(p.seo_description.length)}/۱۶۰)`}><textarea className="input h-20 py-2 text-sm" value={p.seo_description} maxLength={320} onChange={(e) => set({ seo_description: e.target.value })} /></Field>
              <div className="rounded-2xl bg-ink-50/70 p-4 text-sm" aria-label="پیش‌نمایش نتیجهٔ جست‌وجو">
                <p className="truncate font-bold text-[#1a0dab] dark:text-[#8ab4f8]">{p.seo_title || p.title || "عنوان مطلب"}</p>
                <p className="ltr truncate text-right text-xs text-mint-600">/blog/{p.slug || "…"}</p>
                <p className="mt-1 line-clamp-2 text-xs leading-6 text-ink-500">{p.seo_description || p.excerpt || "خلاصهٔ مطلب اینجا نمایش داده می‌شود."}</p>
              </div>
            </div>
          </Panel>
        </div>

        <aside className="min-w-0 space-y-5">
          <Panel title="انتشار">
            <div className="space-y-3">
              <Field label="وضعیت">
                <select className="input" value={p.status} onChange={(e) => set({ status: e.target.value as Post["status"] })}>
                  <option value="draft">پیش‌نویس</option><option value="published">منتشرشده / زمان‌بندی</option><option value="archived">بایگانی</option>
                </select>
              </Field>
              <Field label="تاریخ انتشار (به وقت تهران)" hint="زمان آینده = انتشار خودکار در آن زمان؛ خالی = همین حالا">
                <input type="datetime-local" className="input ltr text-sm" value={p.published_at} onChange={(e) => set({ published_at: e.target.value })} />
              </Field>
              {scheduled && <p className="rounded-xl bg-sun-100 p-2.5 text-xs font-bold text-sun-700">این مطلب در زمان تعیین‌شده خودکار منتشر می‌شود.</p>}
              <Toggle checked={p.is_featured} onChange={(v) => set({ is_featured: v })} label="مطلب ویژه (نمایش در بالای مجله)" size="sm" />
            </div>
          </Panel>

          <Panel title="دسته و نویسنده">
            <div className="space-y-3">
              <Field label="دسته">
                <select className="input" value={p.category_id ?? ""} onChange={(e) => set({ category_id: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">بدون دسته</option>{(cats.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="نویسنده">
                <select className="input" value={p.author_id ?? ""} onChange={(e) => set({ author_id: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">تیم JB Store</option>{(authors.data || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </Field>
              <Field label={`برچسب‌ها (${faDigits(p.tags.length)}/۱۲)`}>
                <div className="flex gap-2"><input aria-label="برچسب جدید" className="input text-sm" value={tagInput} maxLength={40} onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(); } }} placeholder="Enter برای افزودن" />
                  <button type="button" className="btn-outline h-11 px-3" onClick={addTag} aria-label="افزودن برچسب"><Icon name="plus" className="h-4 w-4" /></button></div>
                {p.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{p.tags.map((t) => <span key={t} className="chip bg-brand-50 text-brand-700">#{t}<button onClick={() => set({ tags: p.tags.filter((x) => x !== t) })} aria-label={`حذف ${t}`}><Icon name="x" className="h-3 w-3" /></button></span>)}</div>}
              </Field>
            </div>
          </Panel>

          <Panel title="رسانه">
            <div className="space-y-3">
              <Field label="تصویر کاور" hint="نسبت ۱۶:۹، حداکثر ۵ مگابایت">
                {p.cover_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.cover_url} alt="" className="mb-2 aspect-video w-full rounded-xl object-cover" />
                )}
                <div className="flex gap-2">
                  <input aria-label="آدرس تصویر کاور" className="input ltr text-xs" value={p.cover_url} onChange={(e) => set({ cover_url: e.target.value })} placeholder="https://… یا بارگذاری" />
                  <label className="btn-outline h-11 shrink-0 cursor-pointer px-3" aria-label="بارگذاری کاور">
                    {uploading === "cover" ? <Spinner className="h-4 w-4" /> : <Icon name="paperclip" className="h-4 w-4" />}
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f, "cover"); e.target.value = ""; }} />
                  </label>
                </div>
              </Field>
              <Field label="ویدیو" hint="لینک یوتیوب، آپارات یا فایل mp4/webm"><input className="input ltr text-xs" value={p.video_url} onChange={(e) => set({ video_url: e.target.value })} placeholder="https://www.aparat.com/v/…" /></Field>
            </div>
          </Panel>

          <Panel title={`محصولات مرتبط (${faDigits(p.product_ids.length)}/۸)`}>
            <input aria-label="جست‌وجوی محصول مرتبط" className="input text-sm" value={prodQ} onChange={(e) => setProdQ(e.target.value)} placeholder="جست‌وجوی محصول…" />
            {prodQ.trim().length >= 2 && (
              <ul className="mt-2 divide-y divide-ink-100 rounded-xl border border-ink-100 text-sm">
                {(prodSearch.data || []).filter((x) => !p.product_ids.includes(x.id)).map((x) => (
                  <li key={x.id}><button className="w-full px-3 py-2 text-right hover:bg-brand-50 disabled:opacity-40" disabled={p.product_ids.length >= 8}
                    onClick={() => { set({ product_ids: [...p.product_ids, x.id] }); setProdQ(""); }}>{x.title}</button></li>
                ))}
                {prodSearch.data && !prodSearch.data.length && <li className="px-3 py-2 text-ink-400">موردی یافت نشد</li>}
              </ul>
            )}
            {p.product_ids.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {p.product_ids.map((pid) => {
                  const x = chosen.data?.find((c) => c.id === pid);
                  return <li key={pid} className="flex items-center justify-between gap-2 rounded-xl bg-ink-50 px-3 py-2 text-sm"><span className="truncate">{x?.title || `#${faDigits(pid)}`}</span>
                    <button className="text-danger-600" onClick={() => set({ product_ids: p.product_ids.filter((y) => y !== pid) })} aria-label="حذف"><Icon name="x" className="h-4 w-4" /></button></li>;
                })}
              </ul>
            )}
          </Panel>
        </aside>
      </div>
    </>
  );
}
