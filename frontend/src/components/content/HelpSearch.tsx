"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { parseBlocks, plainText } from "@/components/RichText";
import { faqItems, norm, pageInfo, type ContentPage } from "@/lib/pages";

type Hit = { href: string; page: string; title: string; text: string };

/** Client-side search across every help / legal page and FAQ entry (texts come from GET /pages). */
export function HelpSearch({ pages }: { pages: ContentPage[] }) {
  const [q, setQ] = useState("");
  const index = useMemo(() => {
    const out: (Hit & { n: string })[] = [];
    for (const p of pages) {
      const label = pageInfo(p.key)?.label || p.title;
      if (p.key === "faq") {
        for (const f of faqItems(p.body)) out.push({ href: `/faq`, page: label, title: f.q, text: f.a, n: norm(f.q + " " + f.a) });
        continue;
      }
      let cur = { id: "", title: p.title, text: [] as string[] };
      const push = () => { if (cur.text.length || cur.id) out.push({ href: `/${p.key}${cur.id ? "#" + cur.id : ""}`, page: label, title: cur.title, text: cur.text.join(" "), n: norm(cur.title + " " + cur.text.join(" ")) }); };
      for (const b of parseBlocks(p.body)) {
        if (b.t === "h2" || b.t === "h3") { push(); cur = { id: b.id, title: b.text, text: [] }; }
        else if (b.t === "p" || b.t === "note") cur.text.push(plainText(b.lines.join(" ")));
        else if (b.t === "ul" || b.t === "ol") cur.text.push(plainText(b.items.join(" ")));
      }
      push();
    }
    return out;
  }, [pages]);

  const hits = useMemo(() => {
    const words = norm(q).split(" ").filter((w) => w.length > 1);
    if (!words.length) return [];
    return index.map((h) => ({ h, score: words.reduce((s, w) => s + (h.n.includes(w) ? 1 : 0) + (norm(h.title).includes(w) ? 1 : 0), 0) }))
      .filter((x) => x.score >= words.length).sort((a, b) => b.score - a.score).slice(0, 8).map((x) => x.h);
  }, [index, q]);

  const snippet = (t: string) => {
    const words = norm(q).split(" ").filter(Boolean);
    const n = norm(t);
    const at = Math.max(0, Math.min(...words.map((w) => { const i = n.indexOf(w); return i < 0 ? Infinity : i; })) - 40);
    return (at > 0 ? "…" : "") + t.slice(Number.isFinite(at) ? at : 0, (Number.isFinite(at) ? at : 0) + 160) + "…";
  };

  return (
    <div className="relative mx-auto max-w-2xl">
      <label className="flex items-center gap-3 rounded-[1.6rem] bg-surface px-5 py-4 shadow-[0_24px_48px_-24px_rgb(28_22_66/0.45)] ring-1 ring-white/60 transition focus-within:ring-4 focus-within:ring-white/40">
        <Icon name="search" className="h-6 w-6 shrink-0 text-brand-600" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="مثلاً: بازگشت وجه، زمان تحویل، کیف پول…" aria-label="جستجو در مرکز راهنما"
          className="w-full bg-transparent text-base text-ink-900 outline-none placeholder:text-ink-400 bare-input" />
        {q && <button onClick={() => setQ("")} aria-label="پاک کردن" className="text-ink-400 hover:text-ink-700"><Icon name="x" className="h-5 w-5" /></button>}
      </label>
      {q.trim().length > 1 && (
        <div className="animate-fade absolute inset-x-0 top-full z-20 mt-3 max-h-[60vh] overflow-y-auto rounded-3xl bg-surface p-2 text-right shadow-[0_30px_60px_-20px_rgb(28_22_66/0.5)] ring-1 ring-ink-100" role="listbox">
          {hits.length === 0 ? (
            <div className="p-6 text-center text-sm text-ink-500">
              نتیجه‌ای پیدا نشد.
              <div className="mt-3 flex justify-center gap-2"><Link href="/support/chat" className="btn-primary h-10 text-sm">از پشتیبانی بپرسید</Link><Link href="/account/tickets/new" className="btn-outline h-10 text-sm">ثبت تیکت</Link></div>
            </div>
          ) : hits.map((h, i) => (
            <Link key={i} href={h.href} className="block rounded-2xl px-4 py-3 transition hover:bg-brand-50" role="option" aria-selected="false">
              <span className="text-xs font-bold text-brand-600">{h.page}</span>
              <span className="mt-0.5 block font-extrabold text-ink-900">{h.title}</span>
              {h.text && <span className="mt-1 line-clamp-2 block text-sm leading-6 text-ink-500">{snippet(h.text)}</span>}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
