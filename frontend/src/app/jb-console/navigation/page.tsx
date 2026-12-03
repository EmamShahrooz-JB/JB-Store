"use client";
import { useEffect, useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { ErrorLine, Field, Loading, PageHeader, Panel, Toggle, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDigits } from "@/lib/format";
import type { NavLink, Navigation } from "@/lib/navigation";

const MAX_HEADER = 8, MAX_COLS = 5, MAX_LINKS = 12;
// Same rule as the server: an internal path (/…) or an https:// link.
const validHref = (h: string) => /^(\/([^/\s][^\s]{0,198})?|https:\/\/[^\s]{1,300})$/.test(h.trim());

export default function NavigationAdminPage() {
  return <RequirePerm perm={["content.manage"]}><Editor /></RequirePerm>;
}

function move<T>(arr: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

function LinkRows({ links, onChange, max, allowHighlight }: { links: NavLink[]; onChange: (l: NavLink[]) => void; max: number; allowHighlight?: boolean }) {
  const up = (i: number, patch: Partial<NavLink>) => onChange(links.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-2">
      {links.map((l, i) => {
        const bad = l.href.trim() !== "" && !validHref(l.href);
        return (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 rounded-xl bg-ink-50/70 p-2">
            <input className="input h-9 min-w-0" value={l.label} onChange={(e) => up(i, { label: e.target.value })} placeholder="عنوان" aria-label="عنوان لینک" maxLength={40} />
            <div className="flex justify-end">
              <button type="button" className="btn-ghost h-9 w-8 p-0" aria-label="بالا" disabled={i === 0} onClick={() => onChange(move(links, i, -1))}><Icon name="chevron" className="h-4 w-4 rotate-90" /></button>
              <button type="button" className="btn-ghost h-9 w-8 p-0" aria-label="پایین" disabled={i === links.length - 1} onClick={() => onChange(move(links, i, 1))}><Icon name="chevron" className="h-4 w-4 -rotate-90" /></button>
              <button type="button" className="btn-ghost h-9 w-8 p-0 text-danger-600" aria-label="حذف" onClick={() => onChange(links.filter((_, k) => k !== i))}><Icon name="trash" className="h-4 w-4" /></button>
            </div>
            <input className={`input ltr h-9 min-w-0 text-left text-xs ${bad ? "border-danger-500" : ""}`} value={l.href} onChange={(e) => up(i, { href: e.target.value })}
              placeholder="/sale یا https://…" aria-label="آدرس لینک" aria-invalid={bad} maxLength={300} />
            <div className="flex justify-end">{allowHighlight && <Toggle size="sm" checked={!!l.highlight} onChange={(v) => up(i, { highlight: v })} label="برجسته" />}</div>
          </div>
        );
      })}
      <button type="button" className="btn-outline h-9 text-xs" disabled={links.length >= max} onClick={() => onChange([...links, { label: "", href: "/" }])}>
        <Icon name="plus" className="h-4 w-4" /> افزودن لینک {links.length >= max && `(حداکثر ${faDigits(max)})`}
      </button>
    </div>
  );
}

function Editor() {
  const { data, error, loading, reload } = useAdminData<Navigation>("/admin/navigation");
  const [nav, setNav] = useState<Navigation | null>(null);
  const [dirty, setDirty] = useState(false);
  const { run, busy } = useAction();
  useEffect(() => { if (data) { setNav(data); setDirty(false); } }, [data]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);
  if (loading && !nav) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  if (!nav) return null;
  const change = (patch: Partial<Navigation>) => { setNav({ ...nav, ...patch }); setDirty(true); };
  const all = [...nav.header_links, ...nav.footer_columns.flatMap((c) => c.links)];
  const invalid = all.some((l) => !l.label.trim() || !validHref(l.href)) || nav.footer_columns.some((c) => !c.title.trim());
  const save = async () => {
    const clean = (l: NavLink) => ({ label: l.label.trim(), href: l.href.trim(), ...(l.highlight ? { highlight: true } : {}) });
    const value = { header_links: nav.header_links.map(clean), footer_columns: nav.footer_columns.map((c) => ({ title: c.title.trim(), links: c.links.map(clean) })), footer_tagline: nav.footer_tagline.trim() };
    const r = await run(() => api<Navigation>("/admin/navigation", { method: "PUT", body: { value } }), "منوها ذخیره شد. تغییرات حداکثر تا یک دقیقه در سایت دیده می‌شود.");
    if (r) { setNav(r); setDirty(false); }
  };
  return (
    <>
      <PageHeader title="منوها و فوتر" subtitle="لینک‌های سربرگ (کنار دسته‌بندی‌ها) و ستون‌های فوتر. فقط مسیرهای داخلی سایت (/...) یا لینک‌های https مجازند."
        actions={<button className="btn-primary h-10" disabled={busy || !dirty || invalid} onClick={save}>{busy ? <Spinner /> : <><Icon name="check" className="h-4 w-4" /> ذخیره</>}</button>} />
      {invalid && <p className="mb-3 rounded-xl bg-danger-50 px-4 py-2 text-xs text-danger-600">همهٔ لینک‌ها باید عنوان و آدرس معتبر داشته باشند (مسیر داخلی با / شروع شود یا لینک https باشد).</p>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Panel title="لینک‌های سربرگ" subtitle={`حداکثر ${faDigits(MAX_HEADER)} لینک؛ «برجسته» با رنگ تخفیف نمایش داده می‌شود.`} icon="menu">
          <LinkRows links={nav.header_links} onChange={(header_links) => change({ header_links })} max={MAX_HEADER} allowHighlight />
        </Panel>
        <Panel title="فوتر" subtitle={`حداکثر ${faDigits(MAX_COLS)} ستون و هر ستون ${faDigits(MAX_LINKS)} لینک.`} icon="list"
          actions={<button className="btn-outline h-9 text-xs" disabled={nav.footer_columns.length >= MAX_COLS} onClick={() => change({ footer_columns: [...nav.footer_columns, { title: "ستون جدید", links: [] }] })}><Icon name="plus" className="h-4 w-4" /> ستون</button>}>
          <Field label="شعار زیر لوگو"><textarea className="input h-20 py-2 leading-7" value={nav.footer_tagline} maxLength={300} onChange={(e) => change({ footer_tagline: e.target.value })} /></Field>
          <div className="mt-4 space-y-4">
            {nav.footer_columns.map((c, ci) => (
              <div key={ci} className="rounded-2xl border border-ink-100 p-3">
                <div className="mb-2 flex items-center gap-2">
                  <input className="input h-10 flex-1 font-bold" value={c.title} maxLength={40} aria-label="عنوان ستون"
                    onChange={(e) => change({ footer_columns: nav.footer_columns.map((x, k) => (k === ci ? { ...x, title: e.target.value } : x)) })} />
                  <button type="button" className="btn-ghost h-9 w-9 p-0" aria-label="ستون قبلی" disabled={ci === 0} onClick={() => change({ footer_columns: move(nav.footer_columns, ci, -1) })}><Icon name="chevron" className="h-4 w-4 rotate-90" /></button>
                  <button type="button" className="btn-ghost h-9 w-9 p-0" aria-label="ستون بعدی" disabled={ci === nav.footer_columns.length - 1} onClick={() => change({ footer_columns: move(nav.footer_columns, ci, 1) })}><Icon name="chevron" className="h-4 w-4 -rotate-90" /></button>
                  <button type="button" className="btn-ghost h-9 w-9 p-0 text-danger-600" aria-label="حذف ستون" onClick={() => change({ footer_columns: nav.footer_columns.filter((_, k) => k !== ci) })}><Icon name="trash" className="h-4 w-4" /></button>
                </div>
                <LinkRows links={c.links} max={MAX_LINKS} onChange={(links) => change({ footer_columns: nav.footer_columns.map((x, k) => (k === ci ? { ...x, links } : x)) })} />
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </>
  );
}
