"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { useSession, useToast } from "@/components/providers";
import { PageLoader, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import type { Ticket } from "@/lib/types";

const TYPES = [
  { k: "suggestion", label: "پیشنهاد", icon: "sparkle", hint: "ایده‌ای برای بهتر شدن JB Store دارید؟", ph: "پیشنهاد خود را بنویسید…" },
  { k: "complaint", label: "شکایت", icon: "alert", hint: "از چیزی ناراضی هستید؟ مستقیم به مدیریت می‌رسد.", ph: "شرح شکایت، زمان و شماره سفارش (اگر مرتبط است)…" },
  { k: "bug", label: "گزارش مشکل", icon: "cog", hint: "خطا یا اشکالی در سایت یا ربات دیدید؟", ph: "چه کاری انجام دادید، چه انتظاری داشتید و چه اتفاقی افتاد؟" },
] as const;
type T = (typeof TYPES)[number]["k"];

function Feedback() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const { user, loading } = useSession();
  const initial = (TYPES.find((t) => t.k === sp.get("type"))?.k || "suggestion") as T;
  const [type, setType] = useState<T>(initial);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [order, setOrder] = useState(sp.get("order") || "");
  const [page, setPage] = useState(sp.get("page") || "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Ticket | null>(null);
  const cur = TYPES.find((t) => t.k === type)!;

  useEffect(() => {
    // keep the URL shareable (/feedback?type=bug)
    const u = new URL(window.location.href);
    u.searchParams.set("type", type);
    window.history.replaceState(null, "", u.toString());
  }, [type]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (file && file.size > 5 * 1024 * 1024) { toast("error", "حجم فایل حداکثر ۵ مگابایت است."); return; }
    const fd = new FormData();
    fd.set("subject", `${cur.label}: ${subject.trim()}`.slice(0, 200));
    const env = type === "bug" ? `\n\n—\nصفحه: ${page.trim() || "-"}\nمرورگر: ${navigator.userAgent.slice(0, 160)}\nاندازهٔ صفحه: ${window.innerWidth}×${window.innerHeight}` : "";
    fd.set("body", (body.trim() + env).slice(0, 5000));
    fd.set("category", type);
    fd.set("priority", type === "complaint" ? "high" : "normal");
    if (order.trim()) fd.set("order_number", order.trim().toUpperCase());
    if (file) fd.set("attachment", file);
    setBusy(true);
    try {
      setDone(await api<Ticket>("/tickets", { form: fd }));
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="card mx-auto flex max-w-lg flex-col items-center p-8 text-center">
        <span className="grid h-16 w-16 place-items-center rounded-full bg-mint-500 text-white"><Icon name="check" className="h-8 w-8" strokeWidth={2.4} /></span>
        <h2 className="mt-4 text-xl font-black">ممنون که وقت گذاشتید!</h2>
        <p className="mt-2 leading-8 text-ink-500">پیام شما با شمارهٔ <b className="ltr inline-block">{done.number}</b> ثبت شد و پاسخ آن در همین تیکت و اعلان‌ها به شما اطلاع داده می‌شود.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link href={`/account/tickets/${done.number}`} className="btn-primary">مشاهدهٔ تیکت</Link>
          <button className="btn-outline" onClick={() => { setDone(null); setSubject(""); setBody(""); setFile(null); }}>ارسال پیام دیگر</button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="card p-5 md:p-7">
        <div className="mb-6 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-1.5 rounded-2xl bg-ink-50 p-1.5 sm:gap-2" role="tablist" aria-label="نوع پیام">
          {TYPES.map((t) => (
            <button key={t.k} type="button" role="tab" aria-selected={type === t.k} onClick={() => setType(t.k)}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2.5 text-xs transition sm:flex-row sm:gap-2 sm:px-2 sm:text-sm ${type === t.k ? "bg-surface font-black text-brand-700 shadow-md" : "text-ink-500 hover:text-ink-800"}`}>
              <Icon name={t.icon} className="h-4 w-4 shrink-0" /><span className="truncate">{t.label}</span>
            </button>
          ))}
        </div>
        <p className="mb-5 text-sm text-ink-500">{cur.hint}</p>
        {loading ? <PageLoader /> : !user ? (
          <div className="rounded-3xl bg-gradient-to-br from-brand-50 to-surface p-6 text-center ring-1 ring-brand-100">
            <Icon name="lock" className="mx-auto h-8 w-8 text-brand-600" />
            <p className="mt-3 leading-8 text-ink-600">برای پیگیری پاسخ، ابتدا با شمارهٔ موبایل وارد شوید (کمتر از یک دقیقه).</p>
            <Link href={`/login?next=${encodeURIComponent(`/feedback?type=${type}`)}`} className="btn-primary mt-4">ورود و ادامه</Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label" htmlFor="fb-subj">عنوان</label>
              <input id="fb-subj" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={180} minLength={3} required />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="fb-ord">شماره سفارش (اختیاری)</label>
                <input id="fb-ord" className="input ltr" value={order} onChange={(e) => setOrder(e.target.value)} maxLength={24} placeholder="JB-…" />
              </div>
              {type === "bug" && (
                <div>
                  <label className="label" htmlFor="fb-page">نشانی صفحه (اختیاری)</label>
                  <input id="fb-page" className="input ltr" value={page} onChange={(e) => setPage(e.target.value)} maxLength={300} placeholder="/product/…" />
                </div>
              )}
            </div>
            <div>
              <label className="label" htmlFor="fb-body">متن پیام</label>
              <textarea id="fb-body" className="input h-40 resize-y py-3 leading-7" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4500} minLength={5} required placeholder={cur.ph} />
            </div>
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-ink-200 p-4 text-sm text-ink-500 hover:border-brand-400">
              <Icon name="paperclip" className="h-5 w-5" />
              <span className="min-w-0 flex-1 truncate">{file ? file.name : "پیوست تصویر یا PDF (اختیاری، حداکثر ۵ مگابایت)"}</span>
              <input type="file" className="hidden" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </label>
            {type === "bug" && <p className="text-xs text-ink-400">برای بررسی سریع‌تر، نوع مرورگر و اندازهٔ صفحه به‌صورت خودکار به پیام افزوده می‌شود.</p>}
            <button className="btn-primary h-12 w-full sm:w-auto sm:px-10" disabled={busy}>{busy ? <Spinner /> : <><Icon name="send" className="h-4 w-4" /> ارسال</>}</button>
          </form>
        )}
      </div>
      <aside className="space-y-4">
        <div className="card p-5">
          <h2 className="mb-2 font-black">چه اتفاقی می‌افتد؟</h2>
          <ol className="space-y-3 text-sm leading-7 text-ink-600">
            <li className="flex gap-3"><b className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-100 text-brand-700">۱</b>پیام شما به‌صورت تیکت ثبت و مستقیم به تیم مربوط ارجاع می‌شود.</li>
            <li className="flex gap-3"><b className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-100 text-brand-700">۲</b>شکایت‌ها با اولویت بالا و حداکثر ظرف ۲۴ ساعت کاری بررسی می‌شوند.</li>
            <li className="flex gap-3"><b className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-100 text-brand-700">۳</b>نتیجه در همان تیکت و از طریق اعلان به شما اطلاع داده می‌شود.</li>
          </ol>
        </div>
        <Link href="/disputes" className="card flex items-center gap-3 p-4 text-sm font-bold text-ink-700 hover:text-brand-700"><Icon name="file" className="h-5 w-5 text-brand-600" />فرایند رسیدگی به شکایات</Link>
        <Link href="/support/chat" className="card flex items-center gap-3 p-4 text-sm font-bold text-ink-700 hover:text-brand-700"><Icon name="chat" className="h-5 w-5 text-brand-600" />سؤال فوری دارید؟ پشتیبانی آنلاین</Link>
      </aside>
    </div>
  );
}

export default function FeedbackPage() {
  return (
    <div className="mx-auto max-w-6xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="شکایات، پیشنهادات و گزارش مشکل" icon="thumb" crumbs={[["/help", "مرکز راهنما"]]} subtitle="صدای شما مستقیم به مدیریت JB Store می‌رسد." />
      <Suspense fallback={<PageLoader />}><Feedback /></Suspense>
    </div>
  );
}
