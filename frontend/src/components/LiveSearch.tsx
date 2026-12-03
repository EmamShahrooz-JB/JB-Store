"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { request } from "@/lib/api";
import { toman } from "@/lib/format";
import type { Category } from "@/lib/types";
import { Icon } from "./Icon";
import { ProductImage } from "./ProductImage";
import { Spinner } from "./ui";

type Suggest = { products: { id: number; slug: string; title: string; image_url: string | null; price: string | null; available: boolean; category: Category | null }[]; categories: { slug: string; name: string }[] };

/** Header search with live suggestions (debounced, abortable, keyboard-navigable ARIA combobox). */
export function LiveSearch({ className = "", inputClass = "input h-12 rounded-full pr-12", placeholder = "جست‌وجوی گیفت‌کارت، اشتراک، سرویس…", onNavigate }: {
  className?: string; inputClass?: string; placeholder?: string; onNavigate?: () => void;
}) {
  const router = useRouter();
  const id = useId();
  const [q, setQ] = useState("");
  const [data, setData] = useState<Suggest | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setData(null); setBusy(false); return; }
    const ctrl = new AbortController();
    setBusy(true);
    const t = setTimeout(() => {
      request<Suggest>(`/search/suggest?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => { setData(r.data); setActive(-1); })
        .catch(() => {})
        .finally(() => setBusy(false));
    }, 220);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const links: { href: string; label: string }[] = [
    ...(data?.categories || []).map((c) => ({ href: `/category/${c.slug}`, label: c.name })),
    ...(data?.products || []).map((p) => ({ href: `/product/${p.slug}`, label: p.title })),
  ];
  const go = (href: string) => { setOpen(false); setQ(""); onNavigate?.(); router.push(href); };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (active >= 0 && links[active]) return go(links[active].href);
    const term = q.trim();
    go(term ? `/search?q=${encodeURIComponent(term)}` : "/products");
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!open || !links.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % links.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a <= 0 ? links.length - 1 : a - 1)); }
    else if (e.key === "Escape") setOpen(false);
  };
  const show = open && q.trim().length >= 2;
  let idx = -1;

  return (
    <div ref={box} className={`relative ${className}`}>
      <form onSubmit={submit} role="search">
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
          className={inputClass} placeholder={placeholder} aria-label="جست‌وجو" role="combobox" aria-expanded={show} aria-controls={`${id}-list`}
          aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined} autoComplete="off" maxLength={100} />
        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-brand-500">{busy ? <Spinner className="h-5 w-5" /> : <Icon name="search" className="h-5 w-5" />}</span>
      </form>
      {show && (
        <div id={`${id}-list`} role="listbox" className="card animate-pop absolute inset-x-0 top-[calc(100%+8px)] z-50 max-h-[70vh] origin-top overflow-y-auto p-2 shadow-[var(--shadow-lift)]">
          {data && data.categories.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-b-2 border-dashed border-ink-100 px-2 pb-2.5 pt-1">
              {data.categories.map((c) => { idx++; const i = idx; return (
                <Link key={c.slug} id={`${id}-opt-${i}`} role="option" aria-selected={active === i} href={`/category/${c.slug}`} onClick={(e) => { e.preventDefault(); go(`/category/${c.slug}`); }}
                  className={`chip transition ${active === i ? "bg-brand-solid text-white" : "bg-brand-50 text-brand-700 hover:bg-brand-100"}`}><Icon name="layers" className="h-3.5 w-3.5" /> {c.name}</Link>
              ); })}
            </div>
          )}
          {data?.products.map((p) => { idx++; const i = idx; return (
            <Link key={p.id} id={`${id}-opt-${i}`} role="option" aria-selected={active === i} href={`/product/${p.slug}`} onClick={(e) => { e.preventDefault(); go(`/product/${p.slug}`); }}
              className={`flex items-center gap-3 rounded-2xl p-2 transition ${active === i ? "bg-brand-50" : "hover:bg-ink-50"}`}>
              <span className="relative h-11 w-14 shrink-0 overflow-hidden rounded-xl"><ProductImage src={p.image_url} title={p.title} /></span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-1 text-sm font-bold text-ink-800">{p.title}</span>
                <span className="text-xs text-ink-400">{p.category?.name}</span>
              </span>
              <span className="shrink-0 text-xs font-black text-ink-700">{p.available && p.price ? toman(p.price) : <span className="font-medium text-ink-400">ناموجود</span>}</span>
            </Link>
          ); })}
          {data && !data.products.length && !data.categories.length && <p className="px-3 py-4 text-center text-sm text-ink-500">نتیجه‌ای برای «{q.trim()}» پیدا نشد.</p>}
          <button onClick={submit} className="mt-1 flex w-full items-center justify-center gap-2 rounded-2xl bg-ink-50 px-3 py-2.5 text-sm font-bold text-brand-700 transition hover:bg-brand-50">
            <Icon name="search" className="h-4 w-4" /> همهٔ نتایج برای «{q.trim()}»
          </button>
        </div>
      )}
    </div>
  );
}
