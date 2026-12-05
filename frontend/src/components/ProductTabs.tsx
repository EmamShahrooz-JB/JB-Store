"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, request } from "@/lib/api";
import { faDate, faDigits } from "@/lib/format";
import type { ProductMe, Question, RatingSummary, Review } from "@/lib/types";
import { Icon } from "./Icon";
import { useSession, useToast } from "./providers";
import { Stars } from "./Stars";
import { EmptyState, ErrorBox, Pagination, Spinner } from "./ui";

type Tab = "description" | "specs" | "reviews" | "questions";

export function ProductTabs({ slug, description, specs, summary }: {
  slug: string; description: string | null; specs: { label: string; value: string }[]; summary: RatingSummary;
}) {
  const tabs: [Tab, string, string][] = [
    ...(description ? [["description", "توضیحات", "file"] as [Tab, string, string]] : []),
    ...(specs.length ? [["specs", "مشخصات", "list"] as [Tab, string, string]] : []),
    ["reviews", `نظرات${summary.count ? ` (${faDigits(summary.count)})` : ""}`, "star"],
    ["questions", "پرسش و پاسخ", "question"],
  ];
  const [tab, setTab] = useState<Tab>(tabs[0][0]);
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1);
      if (h === "reviews" || h === "questions" || h === "specs" || h === "description") {
        setTab(h);
        document.getElementById("product-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  return (
    <section id="product-tabs" className="mt-12 scroll-mt-40">
      <div role="tablist" aria-label="اطلاعات محصول" className="card mb-5 flex gap-1 overflow-x-auto p-1.5 scrollbar-none">
        {tabs.map(([k, label, icon]) => (
          <button key={k} role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`}
            onClick={() => { setTab(k); history.replaceState(null, "", `#${k}`); }}
            className={`flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-4 py-3 text-sm transition-all duration-300 ${tab === k ? "bg-gradient-to-b from-brand-400 to-brand-solid font-bold text-white shadow-[0_10px_16px_-8px_rgb(101_66_245/0.75),inset_0_2px_3px_rgb(255_255_255/0.45)]" : "font-semibold text-ink-500 hover:bg-brand-50 hover:text-brand-700"}`}>
            <Icon name={icon} className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="animate-rise">
        {tab === "description" && description && (
          <div className="card p-6 md:p-9"><div className="whitespace-pre-line leading-8 text-ink-700">{description}</div></div>
        )}
        {tab === "specs" && (
          <div className="card overflow-hidden">
            <dl className="divide-y-2 divide-dashed divide-ink-100 text-sm">
              {specs.map((s, i) => (
                <div key={i} className="grid grid-cols-[minmax(7rem,12rem)_minmax(0,1fr)] gap-3 px-5 py-3.5 md:px-8"><dt className="text-ink-500">{s.label}</dt><dd className="font-bold">{s.value}</dd></div>
              ))}
            </dl>
          </div>
        )}
        {tab === "reviews" && <Reviews slug={slug} initial={summary} />}
        {tab === "questions" && <Questions slug={slug} />}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ reviews
function Reviews({ slug, initial }: { slug: string; initial: RatingSummary }) {
  const { user } = useSession();
  const pathname = usePathname() || "/";
  const [summary, setSummary] = useState(initial);
  const [items, setItems] = useState<Review[] | null>(null);
  const [meta, setMeta] = useState({ page: 1, pages: 1 });
  const [filter, setFilter] = useState<{ rating: number | null; verified: boolean; sort: string }>({ rating: null, verified: false, sort: "newest" });
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<ProductMe | null>(null);
  const [writing, setWriting] = useState(false);

  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), sort: filter.sort });
    if (filter.rating) p.set("rating", String(filter.rating));
    if (filter.verified) p.set("verified", "true");
    setError(null);
    request<{ summary: RatingSummary; items: Review[] }>(`/products/${encodeURIComponent(slug)}/reviews?${p}`)
      .then((r) => { setItems(r.data.items); setSummary(r.data.summary); setMeta({ page: r.meta?.page ?? 1, pages: r.meta?.pages ?? 1 }); })
      .catch((e) => setError(e.message));
  }, [slug, page, filter]);
  useEffect(load, [load]);
  useEffect(() => {
    if (user) api<ProductMe>(`/products/${encodeURIComponent(slug)}/me`).then(setMe).catch(() => {});
  }, [user, slug]);

  const avg = summary.average ? Number(summary.average) : 0;
  return (
    <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="card h-fit p-6 lg:sticky lg:top-44">
        <div className="flex items-end gap-3">
          <span className="text-5xl font-black leading-none">{summary.average ? faDigits(summary.average) : "—"}</span>
          <span className="pb-1 text-sm text-ink-400">از ۵</span>
        </div>
        <Stars value={avg} size="h-5 w-5" className="mt-3" />
        <p className="mt-2 text-sm text-ink-500">{summary.count ? `بر اساس ${faDigits(summary.count)} نظر` : "هنوز نظری ثبت نشده است"}</p>
        <div className="mt-5 space-y-2">
          {[5, 4, 3, 2, 1].map((n) => {
            const c = summary.distribution[String(n) as "1"] || 0;
            const pct = summary.count ? Math.round((c / summary.count) * 100) : 0;
            const active = filter.rating === n;
            return (
              <button key={n} onClick={() => { setPage(1); setFilter((f) => ({ ...f, rating: active ? null : n })); }} disabled={!c && !active}
                className={`grid w-full grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 rounded-xl px-1.5 py-1 text-xs transition ${active ? "bg-brand-50 ring-2 ring-brand-300" : "hover:bg-ink-50 disabled:opacity-50"}`}
                aria-label={`فیلتر نظرات ${faDigits(n)} ستاره`} aria-pressed={active}>
                <span className="font-bold text-ink-600">{faDigits(n)} <Icon name="star" filled className="inline-block h-3 w-3" /></span>
                <span className="h-2 overflow-hidden rounded-full bg-ink-100"><span className="block h-full rounded-full bg-gradient-to-l from-sun-400 to-sun-500 transition-all duration-700" style={{ width: `${pct}%` }} /></span>
                <span className="text-ink-400">{faDigits(c)}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-6 border-t-2 border-dashed border-ink-100 pt-5">
          {!user ? (
            <Link href={`/login?next=${encodeURIComponent(pathname + "#reviews")}`} className="btn-primary w-full">برای ثبت نظر وارد شوید</Link>
          ) : me?.review && !writing ? (
            <div className="space-y-2 text-sm">
              <p className="font-bold">نظر شما: <Stars value={me.review.rating} className="mr-1 align-middle" /></p>
              <p className="text-ink-500">{me.review.status === "pending" ? "در انتظار بررسی — پس از تأیید منتشر می‌شود." : me.review.status === "approved" ? "منتشر شده است." : "منتشر نشد (مغایر با قوانین ارسال نظر)."}</p>
              <button className="btn-outline h-10 w-full" onClick={() => setWriting(true)}><Icon name="edit" className="h-4 w-4" /> ویرایش نظر</button>
            </div>
          ) : writing ? (
            <ReviewForm slug={slug} initial={me?.review || null} purchased={!!me?.purchased}
              onDone={(r) => { setWriting(false); setMe((m) => (m ? { ...m, review: r } : m)); }} onCancel={() => setWriting(false)} />
          ) : (
            <button className="btn-primary w-full" onClick={() => setWriting(true)}><Icon name="edit" className="h-4 w-4" /> ثبت نظر و امتیاز</button>
          )}
        </div>
      </aside>
      <div className="min-w-0">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {([["newest", "جدیدترین"], ["highest", "بیشترین امتیاز"], ["lowest", "کمترین امتیاز"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => { setPage(1); setFilter((f) => ({ ...f, sort: k })); }}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${filter.sort === k ? "bg-inverse text-on-inverse" : "bg-surface text-ink-500 shadow-[var(--shadow-soft)] hover:text-ink-900"}`}>{l}</button>
          ))}
          <label className="mr-auto inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-ink-600">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand-600)]" checked={filter.verified} onChange={(e) => { setPage(1); setFilter((f) => ({ ...f, verified: e.target.checked })); }} />
            فقط خریداران
          </label>
        </div>
        {error ? <ErrorBox text={error} onRetry={load} /> : items === null ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="card space-y-3 p-5"><div className="skeleton h-4 w-1/3" /><div className="skeleton h-3 w-5/6" /><div className="skeleton h-3 w-2/3" /></div>)}</div>
        ) : items.length === 0 ? (
          <EmptyState icon="star" title={filter.rating || filter.verified ? "نظری با این فیلتر پیدا نشد" : "اولین نفری باشید که نظر می‌دهد"} text="تجربهٔ خرید شما به دیگران کمک می‌کند انتخاب بهتری داشته باشند." />
        ) : (
          <ul className="space-y-3">
            {items.map((r) => (
              <li key={r.id} className="card p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <Stars value={r.rating} />
                  {r.title && <h3 className="text-sm font-black">{r.title}</h3>}
                  {r.verified && <span className="chip bg-mint-100 text-mint-600"><Icon name="badge" className="h-3.5 w-3.5" /> خریدار</span>}
                </div>
                {r.body && <p className="mt-3 whitespace-pre-line text-sm leading-7 text-ink-700">{r.body}</p>}
                <p className="mt-3 text-xs text-ink-400">{r.author} · {faDate(r.created_at)}</p>
                {r.reply && (
                  <div className="mt-4 rounded-2xl border-r-4 border-brand-400 bg-brand-50/70 p-4 text-sm leading-7">
                    <p className="mb-1 text-xs font-black text-brand-700">پاسخ جی‌بی استور</p>{r.reply}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <Pagination page={meta.page} pages={meta.pages} onChange={setPage} />
      </div>
    </div>
  );
}

function StarInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [hover, setHover] = useState(0);
  const labels = ["", "خیلی بد", "بد", "معمولی", "خوب", "عالی"];
  return (
    <div className="flex items-center gap-2">
      <div className="flex gap-1" role="radiogroup" aria-label="امتیاز" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${faDigits(n)} ستاره`}
            onMouseEnter={() => setHover(n)} onClick={() => onChange(n)}
            className={`text-2xl leading-none transition hover:scale-125 ${(hover || value) >= n ? "text-sun-500" : "text-ink-200"}`}><Icon name="star" filled className="h-6 w-6" /></button>
        ))}
      </div>
      <span className="text-xs font-bold text-ink-500">{labels[hover || value]}</span>
    </div>
  );
}

function ReviewForm({ slug, initial, purchased, onDone, onCancel }: { slug: string; initial: Review | null; purchased: boolean; onDone: (r: Review) => void; onCancel: () => void }) {
  const toast = useToast();
  const [rating, setRating] = useState(initial?.rating || 0);
  const [title, setTitle] = useState(initial?.title || "");
  const [body, setBody] = useState(initial?.body || "");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rating) { toast("error", "لطفاً امتیاز را انتخاب کنید."); return; }
    setBusy(true);
    try {
      const r = await api<Review>(`/products/${encodeURIComponent(slug)}/reviews`, { body: { rating, title: title.trim() || null, body: body.trim() || null } });
      toast("success", "نظر شما ثبت شد و پس از بررسی منتشر می‌شود.");
      onDone(r);
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <StarInput value={rating} onChange={setRating} />
      <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="عنوان نظر (اختیاری)" aria-label="عنوان نظر" />
      <textarea className="input min-h-28 py-3" value={body} onChange={(e) => setBody(e.target.value)} maxLength={3000} placeholder="تجربهٔ خود را بنویسید…" aria-label="متن نظر" />
      <p className="text-xs leading-6 text-ink-400">{purchased ? "نظر شما با نشان «خریدار» نمایش داده می‌شود." : "نشان «خریدار» فقط برای کاربرانی که این محصول را دریافت کرده‌اند نمایش داده می‌شود."}</p>
      <div className="flex gap-2">
        <button className="btn-primary h-11 flex-1" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : "ثبت نظر"}</button>
        <button type="button" className="btn-outline h-11" onClick={onCancel}>انصراف</button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ questions
function Questions({ slug }: { slug: string }) {
  const { user } = useSession();
  const toast = useToast();
  const pathname = usePathname() || "/";
  const [items, setItems] = useState<Question[] | null>(null);
  const [meta, setMeta] = useState({ page: 1, pages: 1 });
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [mine, setMine] = useState<Question[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError(null);
    request<Question[]>(`/products/${encodeURIComponent(slug)}/questions?page=${page}`)
      .then((r) => { setItems(r.data); setMeta({ page: r.meta?.page ?? 1, pages: r.meta?.pages ?? 1 }); })
      .catch((e) => setError(e.message));
  }, [slug, page]);
  useEffect(load, [load]);
  useEffect(() => {
    if (user) api<ProductMe>(`/products/${encodeURIComponent(slug)}/me`).then((m) => setMine(m.pending_questions)).catch(() => {});
  }, [user, slug]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 5) { toast("error", "پرسش باید دست‌کم ۵ کاراکتر باشد."); return; }
    setBusy(true);
    try {
      const q = await api<Question>(`/products/${encodeURIComponent(slug)}/questions`, { body: { question: text.trim() } });
      setMine((m) => [q, ...m]);
      setText("");
      toast("success", "پرسش شما ثبت شد؛ پس از پاسخ کارشناس منتشر و به شما اطلاع داده می‌شود.");
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card p-5">
        {user ? (
          <form onSubmit={submit} className="flex flex-col gap-3 md:flex-row">
            <textarea className="input min-h-[3rem] flex-1 py-3" value={text} onChange={(e) => setText(e.target.value)} maxLength={600}
              placeholder="پرسش خود را دربارهٔ این محصول بنویسید…" aria-label="پرسش" rows={2} />
            <button className="btn-primary h-12 md:w-40" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <><Icon name="send" className="h-4 w-4" /> ثبت پرسش</>}</button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-500">سؤالی دربارهٔ این محصول دارید؟ کارشناسان ما پاسخ می‌دهند.</p>
            <Link href={`/login?next=${encodeURIComponent(pathname + "#questions")}`} className="btn-primary h-11">ورود و ثبت پرسش</Link>
          </div>
        )}
        {mine.length > 0 && (
          <ul className="mt-4 space-y-2 border-t-2 border-dashed border-ink-100 pt-4">
            {mine.map((q) => <li key={q.id} className="flex items-start gap-2 text-sm text-ink-600"><span className="chip shrink-0 bg-sun-100 text-sun-700">در انتظار پاسخ</span>{q.question}</li>)}
          </ul>
        )}
      </div>
      {error ? <ErrorBox text={error} onRetry={load} /> : items === null ? (
        <div className="card space-y-3 p-5"><div className="skeleton h-4 w-2/3" /><div className="skeleton h-3 w-1/2" /></div>
      ) : items.length === 0 ? (
        <EmptyState icon="question" title="هنوز پرسشی پاسخ داده نشده" text="اولین سؤال را بپرسید؛ پاسخ کارشناس برای همه نمایش داده می‌شود." />
      ) : (
        <ul className="space-y-3">
          {items.map((q) => (
            <li key={q.id} className="card p-5">
              <p className="flex items-start gap-2 font-bold"><span className="clay-icon h-7 w-7 shrink-0 rounded-lg bg-brand-50 text-xs text-brand-700">پ</span><span className="pt-0.5 leading-7">{q.question}</span></p>
              <p className="mr-9 mt-0.5 text-xs text-ink-400">{q.author} · {faDate(q.created_at)}</p>
              {q.answer && (
                <div className="mr-9 mt-3 rounded-2xl bg-mint-100/60 p-4 text-sm leading-7 text-ink-700">
                  <span className="mb-1 block text-xs font-black text-mint-600">پاسخ کارشناس جی‌بی استور</span>{q.answer}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Pagination page={meta.page} pages={meta.pages} onChange={setPage} />
    </div>
  );
}
