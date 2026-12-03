"use client";
import Link from "next/link";
import { Suspense, useCallback, useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { Empty, ErrorLine, Loading, PageHeader, Pager, Panel, SearchBox, Select, qs, useAction, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { api } from "@/lib/api";
import { faDigits, timeAgo } from "@/lib/format";

type Row = {
  id: number; question: string; answer: string | null; author: string; created_at: string; answered_at: string | null;
  status: "pending" | "published" | "rejected"; user_id: number; phone: string; product: { id: number; slug: string; title: string };
};
const STATUS: [string, string][] = [["pending", "بی‌پاسخ"], ["published", "منتشر شده"], ["rejected", "رد شده"]];
const STATUS_STYLE: Record<string, string> = { pending: "bg-sun-100 text-sun-700", published: "bg-mint-100 text-mint-600", rejected: "bg-danger-50 text-danger-600" };

export default function QuestionsPage() {
  return <RequirePerm perm={["reviews.manage"]}><Suspense fallback={<Loading />}><Questions /></Suspense></RequirePerm>;
}

function Questions() {
  const [f, set] = useUrlFilters(["q", "status", "page"] as const);
  const status = f.status || "pending";
  const { data, meta, error, loading, reload } = useAdminData<Row[]>(`/admin/questions${qs({ q: f.q, status: status === "all" ? "" : status, page: f.page || 1, page_size: 20 })}`);
  const onQ = useCallback((q: string) => set({ q }), [set]);
  return (
    <>
      <PageHeader title="پرسش و پاسخ محصولات" icon="question" subtitle="با ثبت پاسخ، پرسش منتشر و به کاربر اطلاع داده می‌شود." />
      <Panel pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-4">
          <SearchBox value={f.q} onChange={onQ} placeholder="محصول، متن پرسش یا موبایل" />
          <Select label="وضعیت" value={status} onChange={(v) => set({ status: v })} options={[...STATUS, ["all", "همه"]]} />
        </div>
        {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !data?.length ? (
          <Empty icon="question" text={status === "pending" ? "پرسش بی‌پاسخی وجود ندارد." : "پرسشی یافت نشد."} />
        ) : (
          <>
            <ul className="divide-y divide-ink-100">{data.map((q) => <QuestionRow key={q.id} q={q} onChange={reload} />)}</ul>
            <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
          </>
        )}
      </Panel>
    </>
  );
}

function QuestionRow({ q, onChange }: { q: Row; onChange: () => void }) {
  const { run, busy } = useAction();
  const [answer, setAnswer] = useState(q.answer || "");
  const [editing, setEditing] = useState(!q.answer && q.status === "pending");
  const patch = (body: Record<string, unknown>, msg: string) => run(() => api(`/admin/questions/${q.id}`, { method: "PATCH", body }), msg).then((x) => x && onChange());
  return (
    <li className="p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`chip ${STATUS_STYLE[q.status]}`}>{STATUS.find((s) => s[0] === q.status)?.[1]}</span>
        <Link href={`/product/${q.product.slug}#questions`} target="_blank" className="text-sm font-bold text-brand-700 hover:underline">{q.product.title} <Icon name="external" className="inline h-3.5 w-3.5" /></Link>
        <span className="mr-auto text-xs text-ink-400"><span className="ltr">{faDigits(q.phone)}</span> · {timeAgo(q.created_at)}</span>
      </div>
      <p className="mt-2 font-bold leading-7">{q.question}</p>
      {editing ? (
        <div className="mt-3 space-y-2">
          <textarea aria-label="پاسخ کارشناس" className="input min-h-20 py-2.5 text-sm" value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={3000} placeholder="پاسخ کارشناس (عمومی منتشر می‌شود)" />
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary h-9 px-4 text-xs" disabled={busy || answer.trim().length < 2} onClick={() => patch({ answer }, "پاسخ منتشر شد.")}><Icon name="send" className="h-4 w-4" /> انتشار پاسخ</button>
            {q.answer && <button className="btn-ghost h-9 px-3 text-xs" onClick={() => { setAnswer(q.answer || ""); setEditing(false); }}>انصراف</button>}
            {q.status !== "rejected" && <button className="btn-outline h-9 px-4 text-xs text-danger-600" disabled={busy} onClick={() => patch({ status: "rejected" }, "پرسش رد شد.")}>رد (نامرتبط/نامناسب)</button>}
          </div>
        </div>
      ) : (
        <>
          {q.answer && <div className="mt-3 rounded-xl bg-mint-100/60 p-3 text-sm leading-7"><b className="text-xs text-mint-600">پاسخ: </b>{q.answer}</div>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-outline h-9 px-4 text-xs" onClick={() => setEditing(true)}><Icon name="edit" className="h-4 w-4" /> {q.answer ? "ویرایش پاسخ" : "پاسخ"}</button>
            {q.status === "rejected" && q.answer && <button className="btn-outline h-9 px-4 text-xs" disabled={busy} onClick={() => patch({ status: "published" }, "منتشر شد.")}>انتشار دوباره</button>}
            {q.status === "published" && <button className="btn-outline h-9 px-4 text-xs text-danger-600" disabled={busy} onClick={() => patch({ status: "rejected" }, "از نمایش خارج شد.")}>عدم نمایش</button>}
          </div>
        </>
      )}
    </li>
  );
}
