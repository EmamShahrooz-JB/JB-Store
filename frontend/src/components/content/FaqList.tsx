"use client";
import { useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { faqItems, norm } from "@/lib/pages";

/** Searchable FAQ accordion (data: the FAQ page body from the backend). */
export function FaqList({ body, initialQuery = "" }: { body: string; initialQuery?: string }) {
  const items = useMemo(() => faqItems(body), [body]);
  const [q, setQ] = useState(initialQuery);
  const shown = useMemo(() => {
    const n = norm(q);
    if (!n) return items;
    return items.filter((x) => norm(x.q + " " + x.a).includes(n));
  }, [items, q]);
  return (
    <div>
      <label className="clay-in mb-5 flex items-center gap-3 px-4 py-3">
        <Icon name="search" className="h-5 w-5 shrink-0 text-ink-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در سؤالات…" aria-label="جستجو در سؤالات متداول"
          className="w-full bg-transparent text-sm outline-none placeholder:text-ink-400" />
        {q && <button onClick={() => setQ("")} className="text-ink-400 hover:text-ink-700" aria-label="پاک کردن"><Icon name="x" className="h-4 w-4" /></button>}
      </label>
      {shown.length === 0 ? (
        <p className="rounded-2xl bg-ink-50 p-6 text-center text-sm text-ink-500">سؤالی با این عبارت پیدا نشد. از <a href="/support/chat" className="font-bold text-brand-700">پشتیبانی آنلاین</a> بپرسید.</p>
      ) : (
        <div className="space-y-3">
          {shown.map((x, i) => (
            <details key={x.q} className="clay-in group px-5 py-4 transition open:bg-surface open:shadow-[var(--shadow-soft)]" open={i === 0 && !q}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-extrabold text-ink-900">
                {x.q}
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-100 text-xl text-brand-700 transition group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <p className="mt-3 leading-8 text-ink-600">{x.a}</p>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
