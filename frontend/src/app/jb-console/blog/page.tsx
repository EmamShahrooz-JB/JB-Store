"use client";
import Link from "next/link";
import { Suspense, useCallback, useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ConfirmAction, DataTable, ErrorLine, Loading, PageHeader, Pager, Panel, SearchBox, Select, qs, useAction, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { api } from "@/lib/api";
import { faDateTime, faDigits, timeAgo } from "@/lib/format";

export type AdminPost = {
  id: number; slug: string; title: string; state: "draft" | "published" | "scheduled" | "archived" | "deleted"; status: string;
  category: { id: number; name: string } | null; author: { name: string } | null; published_at: string | null; updated_at: string | null;
  views: number; is_featured: boolean; reading_minutes: number; cover_url: string | null;
};
export const STATE_FA: Record<string, [string, string]> = {
  draft: ["پیش‌نویس", "bg-ink-100 text-ink-600"], published: ["منتشرشده", "bg-mint-100 text-mint-600"],
  scheduled: ["زمان‌بندی‌شده", "bg-sun-100 text-sun-700"], archived: ["بایگانی", "bg-ink-50 text-ink-500"], deleted: ["حذف‌شده", "bg-danger-50 text-danger-600"],
};

export default function BlogAdminPage() {
  return <RequirePerm perm={["content.manage"]}><Suspense fallback={<Loading />}><Posts /></Suspense></RequirePerm>;
}

function Posts() {
  const { href } = useAdmin();
  const [f, set] = useUrlFilters(["q", "state", "category_id", "page"] as const);
  const cats = useAdminData<{ id: number; name: string }[]>("/admin/blog/categories");
  const { data, meta, error, loading, reload } = useAdminData<AdminPost[]>(`/admin/blog/posts${qs({ q: f.q, state: f.state, category_id: f.category_id, page: f.page || 1, page_size: 20 })}`);
  const onQ = useCallback((q: string) => set({ q }), [set]);
  const counts = (meta?.counts || {}) as Record<string, number>;
  const { run, busy } = useAction();
  const [del, setDel] = useState<AdminPost | null>(null);
  const tabs: [string, string][] = [["", "همه"], ["published", "منتشرشده"], ["scheduled", "زمان‌بندی"], ["draft", "پیش‌نویس"], ["archived", "بایگانی"], ["deleted", "سطل بازیافت"]];
  return (
    <>
      <PageHeader title="مجله و وبلاگ" subtitle="راهنماها، آموزش‌ها، اخبار، نقد و بررسی و ویدیوها. مطالب حذف‌شده قابل بازگردانی هستند."
        actions={<>
          <Link href={href("/blog/taxonomy")} className="btn-outline h-10 text-sm"><Icon name="layers" className="h-4 w-4" />دسته‌ها و نویسندگان</Link>
          <Link href={href("/blog/new")} className="btn-primary h-10 text-sm"><Icon name="plus" className="h-4 w-4" />مطلب جدید</Link>
        </>} />
      <Panel pad={false}>
        <div className="flex gap-1 overflow-x-auto border-b border-ink-100 px-4 pt-3 scrollbar-none" role="tablist">
          {tabs.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={(f.state || "") === k} onClick={() => set({ state: k })}
              className={`-mb-px whitespace-nowrap border-b-2 px-3 pb-2.5 text-sm font-bold transition ${(f.state || "") === k ? "border-brand-600 text-brand-700" : "border-transparent text-ink-500 hover:text-ink-800"}`}>
              {l}{counts[k || "all"] ? <span className="mr-1 text-xs font-normal text-ink-400">({faDigits(counts[k || "all"])})</span> : null}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-4">
          <SearchBox value={f.q} onChange={onQ} placeholder="عنوان یا نامک" />
          <Select label="دسته" value={f.category_id} onChange={(v) => set({ category_id: v })} options={[["", "همهٔ دسته‌ها"], ...(cats.data || []).map((c) => [String(c.id), c.name] as [string, string])]} />
        </div>
        {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : (
          <>
            <DataTable rows={data || []} rowKey={(r) => r.id} empty={f.state === "deleted" ? "سطل بازیافت خالی است." : "مطلبی یافت نشد. اولین مطلب را بنویسید."}
              onRowHref={(r) => href(`/blog/${r.id}`)}
              cols={[
                { key: "t", label: "عنوان", render: (r) => <span className="inline-flex max-w-[320px] items-center gap-2 truncate">{r.is_featured && <Icon name="star" className="h-4 w-4 shrink-0 text-sun-500" />}{r.title}</span> },
                { key: "s", label: "وضعیت", render: (r) => <span className={`chip ${STATE_FA[r.state][1]}`}>{STATE_FA[r.state][0]}</span> },
                { key: "c", label: "دسته", render: (r) => r.category?.name || <span className="text-ink-300">—</span> },
                { key: "a", label: "نویسنده", render: (r) => r.author?.name || <span className="text-ink-300">—</span> },
                { key: "p", label: "انتشار", render: (r) => r.published_at ? <span title={faDateTime(r.published_at)}>{faDateTime(r.published_at)}</span> : <span className="text-ink-300">—</span> },
                { key: "v", label: "بازدید", render: (r) => faDigits(r.views) },
                { key: "u", label: "ویرایش", render: (r) => <span className="text-xs text-ink-400">{timeAgo(r.updated_at)}</span> },
                { key: "x", label: "", className: "text-left", render: (r) => (
                  <span className="inline-flex gap-1">
                    {r.state === "published" && <a href={`/blog/${encodeURIComponent(r.slug)}`} target="_blank" rel="noreferrer" className="btn-ghost h-8 px-2" aria-label="مشاهده"><Icon name="external" className="h-4 w-4" /></a>}
                    {r.state === "deleted"
                      ? <button className="btn-ghost h-8 px-2 text-xs" disabled={busy} onClick={() => run(() => api(`/admin/blog/posts/${r.id}/restore`, { method: "POST" }), "مطلب به پیش‌نویس‌ها بازگشت.").then((x) => x && reload())}><Icon name="refresh" className="h-4 w-4" />بازگردانی</button>
                      : <button className="btn-ghost h-8 px-2 text-danger-600" onClick={() => setDel(r)} aria-label="حذف"><Icon name="trash" className="h-4 w-4" /></button>}
                  </span>
                ) },
              ]} />
            <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
          </>
        )}
      </Panel>
      <ConfirmAction open={!!del} onClose={() => setDel(null)} title="انتقال به سطل بازیافت" danger confirmLabel="حذف" busy={busy}
        text={`«${del?.title}» از مجله برداشته می‌شود و بعداً قابل بازگردانی است.`}
        onConfirm={() => run(() => api(`/admin/blog/posts/${del!.id}`, { method: "DELETE" }), "مطلب حذف شد.").then((x) => { if (x) { setDel(null); reload(); } })} />
    </>
  );
}
