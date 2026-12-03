"use client";
import { useRef, useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ConfirmAction, ErrorLine, Loading, PageHeader, Pager, Panel, qs, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { CopyButton, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits } from "@/lib/format";

type FileRow = { name: string; url: string; size: number; folder: string; modified_at: string; is_image: boolean; in_use: boolean };
const size = (b: number) => (!b ? "۰" : b >= 1048576 ? `${faDigits((b / 1048576).toFixed(1))} مگابایت` : `${faDigits(Math.max(1, Math.round(b / 1024)))} کیلوبایت`);

export default function FilesPage() {
  return <RequirePerm perm={[]} any={["content.manage", "products.manage"]}><Files /></RequirePerm>;
}

function Files() {
  const [folder, setFolder] = useState("media");
  const [page, setPage] = useState(1);
  const { data, meta, error, loading, reload } = useAdminData<FileRow[]>(`/admin/files${qs({ folder, page })}`);
  const [del, setDel] = useState<FileRow | null>(null);
  const { run, busy } = useAction();
  const { can } = useAdmin();
  const ref = useRef<HTMLInputElement>(null);
  const folders = (meta?.folders || { media: "رسانهٔ عمومی", products: "تصاویر محصولات", blog: "تصاویر مجله" }) as Record<string, string>;
  const upload = async (files: FileList) => {
    let okCount = 0;
    for (const file of Array.from(files).slice(0, 10)) {
      const form = new FormData();
      form.append("file", file);
      if (await run(() => api("/admin/files", { form }))) okCount++;
    }
    if (okCount) { setFolder("media"); setPage(1); reload(); }
  };
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="مدیریت فایل‌ها" subtitle="تصاویر عمومی سایت (لوگو برندها، بنر کمپین‌ها، تصاویر محتوا). حداکثر ۵ مگابایت؛ فرمت‌های PNG، JPG، WEBP و GIF. فایل‌های در حال استفاده قابل حذف نیستند و حذف‌ها به سطل بازیافت سرور منتقل می‌شوند."
        actions={can("content.manage") || can("products.manage") ? (
          <button className="btn-primary h-10" disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Spinner /> : <><Icon name="paperclip" className="h-4 w-4" /> بارگذاری</>}</button>
        ) : undefined} />
      <input ref={ref} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { if (e.target.files?.length) upload(e.target.files); e.target.value = ""; }} />
      <Panel pad={false} actions={
        <div className="flex flex-wrap gap-2">
          {Object.entries(folders).map(([k, l]) => (
            <button key={k} aria-pressed={folder === k} onClick={() => { setFolder(k); setPage(1); }}
              className={`chip py-2 transition ${folder === k ? "bg-brand-solid text-white" : "bg-ink-50 text-ink-600 hover:bg-brand-50"}`}>{l}</button>
          ))}
        </div>
      } title={`${faDigits(meta?.total ?? 0)} فایل`} subtitle={meta?.total_bytes != null ? `حجم کل: ${size(Number(meta.total_bytes))}` : undefined}>
        {loading && !data ? <Loading /> : (data || []).length === 0 ? (
          <div className="p-10 text-center text-sm text-ink-400"><Icon name="file" className="mx-auto mb-2 h-10 w-10 text-ink-200" />فایلی در این پوشه نیست.</div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
            {(data || []).map((f) => (
              <li key={f.name} className="group overflow-hidden rounded-2xl border border-ink-100 bg-surface">
                <a href={f.url} target="_blank" rel="noreferrer" className="relative block aspect-square bg-[repeating-conic-gradient(var(--color-ink-50)_0%_25%,white_0%_50%)] bg-[length:16px_16px]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {f.is_image ? <img src={f.url} alt="" loading="lazy" className="h-full w-full object-contain" /> : <Icon name="file" className="absolute inset-0 m-auto h-10 w-10 text-ink-300" />}
                  {f.in_use && <span className="chip absolute right-2 top-2 bg-mint-100 text-mint-600">در حال استفاده</span>}
                </a>
                <div className="space-y-1 p-2.5">
                  <div className="ltr truncate text-[11px] text-ink-500" title={f.name}>{f.name}</div>
                  <div className="flex items-center justify-between text-[11px] text-ink-400"><span>{size(f.size)}</span><span>{faDateTime(f.modified_at)}</span></div>
                  <div className="flex items-center gap-1">
                    <CopyButton text={f.url} label="کپی آدرس" />
                    <button className="btn-ghost mr-auto h-8 w-8 p-0 text-danger-600 disabled:opacity-30" aria-label="حذف" disabled={f.in_use}
                      title={f.in_use ? "این فایل در محصول، مقاله، برند، کمپین یا تنظیمات استفاده شده است." : "حذف"} onClick={() => setDel(f)}><Icon name="trash" className="h-4 w-4" /></button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pager meta={meta} onPage={setPage} />
      </Panel>
      <ConfirmAction open={!!del} onClose={() => setDel(null)} busy={busy} danger title="حذف فایل" confirmLabel="حذف"
        text="فایل از دسترس عمومی خارج و به سطل بازیافت سرور منتقل می‌شود (بازیابی فقط از طریق سرور)."
        onConfirm={async () => { if (del && (await run(() => api(`/admin/files/${del.folder}/${del.name}`, { method: "DELETE" }), "فایل حذف شد."))) { setDel(null); reload(); } }} />
    </>
  );
}
