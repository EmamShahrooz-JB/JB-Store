"use client";
import Link from "next/link";
import { Suspense, useCallback, useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { Empty, ErrorLine, Loading, PageHeader, Pager, Panel, SearchBox, Select, qs, useAction, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Stars } from "@/components/Stars";
import { api } from "@/lib/api";
import { faDigits, timeAgo } from "@/lib/format";

type Row = {
  id: number; rating: number; title: string | null; body: string | null; verified: boolean; author: string; created_at: string; reply: string | null;
  status: "pending" | "approved" | "rejected"; user_id: number; phone: string; product: { id: number; slug: string; title: string };
};
const STATUS: [string, string][] = [["pending", "در انتظار بررسی"], ["approved", "منتشر شده"], ["rejected", "رد شده"]];
const STATUS_STYLE: Record<string, string> = { pending: "bg-sun-100 text-sun-700", approved: "bg-mint-100 text-mint-600", rejected: "bg-danger-50 text-danger-600" };

export default function ReviewsPage() {
  return <RequirePerm perm={["reviews.manage"]}><Suspense fallback={<Loading />}><Reviews /></Suspense></RequirePerm>;
}

function Reviews() {
  const [f, set] = useUrlFilters(["q", "status", "rating", "page"] as const);
  const status = f.status || "pending";
  const { data, meta, error, loading, reload } = useAdminData<Row[]>(`/admin/reviews${qs({ q: f.q, status: status === "all" ? "" : status, rating: f.rating, page: f.page || 1, page_size: 20 })}`);
  const onQ = useCallback((q: string) => set({ q }), [set]);
  return (
    <>
      <PageHeader title="نظرات و امتیازها" icon="star" subtitle="نظرها پیش از انتشار بررسی می‌شوند؛ نشان «خریدار» خودکار و فقط برای سفارش‌های تحویل‌شده است." />
      <Panel pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-4">
          <SearchBox value={f.q} onChange={onQ} placeholder="محصول، متن نظر یا موبایل" />
          <Select label="وضعیت" value={status} onChange={(v) => set({ status: v })} options={[...STATUS, ["all", "همه"]]} />
          <Select label="امتیاز" value={f.rating} onChange={(rating) => set({ rating })} options={[["", "همه امتیازها"], ...[5, 4, 3, 2, 1].map((n) => [String(n), `${faDigits(n)} ستاره`] as [string, string])]} />
        </div>
        {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !data?.length ? (
          <Empty icon="star" text={status === "pending" ? "نظری در انتظار بررسی نیست." : "نظری یافت نشد."} />
        ) : (
          <>
            <ul className="divide-y divide-ink-100">{data.map((r) => <ReviewRow key={r.id} r={r} onChange={reload} />)}</ul>
            <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
          </>
        )}
      </Panel>
    </>
  );
}

function ReviewRow({ r, onChange }: { r: Row; onChange: () => void }) {
  const { run, busy } = useAction();
  const [reply, setReply] = useState(r.reply || "");
  const [showReply, setShowReply] = useState(false);
  const patch = (body: Record<string, unknown>, msg: string) => run(() => api(`/admin/reviews/${r.id}`, { method: "PATCH", body }), msg).then((x) => x && onChange());
  return (
    <li className="p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Stars value={r.rating} size="h-4 w-4" />
        <span className={`chip ${STATUS_STYLE[r.status]}`}>{STATUS.find((s) => s[0] === r.status)?.[1]}</span>
        {r.verified && <span className="chip bg-mint-100 text-mint-600">خریدار</span>}
        <Link href={`/product/${r.product.slug}#reviews`} target="_blank" className="text-sm font-bold text-brand-700 hover:underline">{r.product.title} <Icon name="external" className="inline h-3.5 w-3.5" /></Link>
        <span className="mr-auto text-xs text-ink-400"><span className="ltr">{faDigits(r.phone)}</span> · {timeAgo(r.created_at)}</span>
      </div>
      {r.title && <p className="mt-2 font-black">{r.title}</p>}
      {r.body ? <p className="mt-1 whitespace-pre-line text-sm leading-7 text-ink-700">{r.body}</p> : <p className="mt-1 text-sm text-ink-400">— فقط امتیاز، بدون متن —</p>}
      {r.reply && !showReply && <div className="mt-3 rounded-xl border-r-4 border-brand-400 bg-brand-50/60 p-3 text-sm"><b className="text-xs text-brand-700">پاسخ فروشگاه: </b>{r.reply}</div>}
      {showReply && (
        <div className="mt-3 space-y-2">
          <textarea aria-label="پاسخ فروشگاه" className="input min-h-20 py-2.5 text-sm" value={reply} onChange={(e) => setReply(e.target.value)} maxLength={3000} placeholder="پاسخ عمومی فروشگاه (زیر نظر نمایش داده می‌شود)" />
          <div className="flex gap-2">
            <button className="btn-primary h-9 px-4 text-xs" disabled={busy} onClick={() => patch({ reply }, "پاسخ ذخیره شد.").then(() => setShowReply(false))}>ذخیرهٔ پاسخ</button>
            <button className="btn-ghost h-9 px-3 text-xs" onClick={() => setShowReply(false)}>انصراف</button>
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {r.status !== "approved" && <button className="btn-primary h-9 px-4 text-xs" disabled={busy} onClick={() => patch({ status: "approved" }, "نظر منتشر شد.")}><Icon name="check" className="h-4 w-4" /> تأیید و انتشار</button>}
        {r.status !== "rejected" && <button className="btn-outline h-9 px-4 text-xs text-danger-600" disabled={busy} onClick={() => patch({ status: "rejected" }, "نظر رد شد.")}><Icon name="x" className="h-4 w-4" /> رد</button>}
        {!showReply && <button className="btn-outline h-9 px-4 text-xs" onClick={() => setShowReply(true)}><Icon name="chat" className="h-4 w-4" /> {r.reply ? "ویرایش پاسخ" : "پاسخ"}</button>}
      </div>
    </li>
  );
}
