"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { request } from "@/lib/api";
import { faDigits } from "@/lib/format";

type Hit = { id: number; title: string; image_url: string | null; status?: string; deleted?: boolean };

/** Ordered multi-select of products with server search (admin catalogue). Order = display order on the campaign page. */
export function ProductPicker({ value, onChange, max = 60 }: { value: number[]; onChange: (ids: number[]) => void; max?: number }) {
  const [names, setNames] = useState<Record<number, Hit>>({});
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const missing = value.filter((id) => !names[id]).join(",");

  useEffect(() => {
    if (!missing) return;
    // titles for already-selected ids (admin list endpoint pages through everything, so ask by id one batch at a time)
    Promise.all(missing.split(",").slice(0, 60).map((id) => request<Hit>(`/admin/products/${id}`).then((r) => r.data).catch(() => ({ id: Number(id), title: `#${id} (یافت نشد)`, image_url: null }))))
      .then((rows) => setNames((n) => ({ ...n, ...Object.fromEntries(rows.map((r) => [r.id, r])) })));
  }, [missing]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      request<Hit[]>(`/admin/products?q=${encodeURIComponent(term)}&page_size=8`, { signal: ctrl.signal }).then((r) => { setHits(r.data); setOpen(true); }).catch(() => {});
    }, 250);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  const add = (h: Hit) => {
    setNames((n) => ({ ...n, [h.id]: h }));
    if (!value.includes(h.id) && value.length < max) onChange([...value, h.id]);
    setQ(""); setOpen(false);
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div>
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
        <input className="input pr-9" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => hits.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder="جست‌وجوی نام محصول برای افزودن…" aria-label="جست‌وجوی محصول" />
        {open && hits.length > 0 && (
          <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-xl border border-ink-100 bg-surface p-1 shadow-[var(--shadow-lift)]">
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(h)} disabled={value.includes(h.id)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-right text-sm hover:bg-brand-50 disabled:opacity-40">
                  <span className="ltr w-10 shrink-0 text-xs text-ink-400">#{faDigits(h.id)}</span>
                  <span className="min-w-0 flex-1 truncate">{h.title}</span>
                  {h.status && h.status !== "active" && <span className="chip bg-ink-100 text-ink-500">غیرفعال</span>}
                  {value.includes(h.id) ? <Icon name="check" className="h-4 w-4 text-mint-600" /> : <Icon name="plus" className="h-4 w-4 text-brand-600" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {value.length > 0 ? (
        <ol className="mt-2 space-y-1">
          {value.map((id, i) => (
            <li key={id} className="flex items-center gap-2 rounded-xl bg-ink-50 px-3 py-1.5 text-sm">
              <span className="w-5 text-xs text-ink-400">{faDigits(i + 1)}</span>
              <span className="min-w-0 flex-1 truncate">{names[id]?.title || `#${faDigits(id)}`}</span>
              <button type="button" className="btn-ghost h-7 w-7 p-0" aria-label="بالا" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="chevron" className="h-4 w-4 rotate-90" /></button>
              <button type="button" className="btn-ghost h-7 w-7 p-0" aria-label="پایین" disabled={i === value.length - 1} onClick={() => move(i, 1)}><Icon name="chevron" className="h-4 w-4 -rotate-90" /></button>
              <button type="button" className="btn-ghost h-7 w-7 p-0 text-danger-600" aria-label="حذف" onClick={() => onChange(value.filter((x) => x !== id))}><Icon name="x" className="h-4 w-4" /></button>
            </li>
          ))}
        </ol>
      ) : <p className="mt-2 text-xs text-ink-400">محصولی انتخاب نشده است.</p>}
    </div>
  );
}
