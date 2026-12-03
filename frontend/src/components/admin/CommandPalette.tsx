"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { toLatinDigits } from "@/lib/format";
import { NAV } from "./nav";

type Cmd = { id: string; label: string; hint?: string; icon: string; href: string; group: string };

/**
 * Ctrl/⌘+K quick switcher: jump to any permitted console page, open an order/ticket by number,
 * or run a search in orders/users/products. Pure navigation — it never performs actions itself.
 */
export function CommandPalette({ open, onClose, onGo, can, href }: {
  open: boolean; onClose: () => void; onGo: (href: string) => void;
  can: (...p: string[]) => boolean; href: (p?: string) => string;
}) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setActive(0);
    requestAnimationFrame(() => input.current?.focus());
  }, [open]);

  const pages = useMemo<Cmd[]>(() => {
    const out: Cmd[] = [];
    for (const g of NAV) for (const i of g.items) {
      if (i.perm && !can(...i.perm)) continue;
      if (i.anyPerm && !i.anyPerm.some((x) => can(x))) continue;
      out.push({ id: "p" + i.path, label: i.label, hint: [g.group, i.keywords].filter(Boolean).join(" "), icon: i.icon, href: href(i.path), group: "صفحه‌ها" });
    }
    if (can("products.manage")) out.push({ id: "new-product", label: "افزودن محصول جدید", hint: "ساخت محصول", icon: "plus", href: href("/products/new"), group: "اقدام سریع" });
    return out;
  }, [can, href]);

  const items = useMemo<Cmd[]>(() => {
    const raw = q.trim();
    const t = toLatinDigits(raw);
    const lower = raw.toLowerCase();
    const dynamic: Cmd[] = [];
    if (t) {
      const order = t.match(/^(?:jb-?)?(\d{8,})$/i);
      if (order && can("orders.view")) {
        const n = `JB-${order[1]}`;
        dynamic.push({ id: "o", label: `باز کردن سفارش ${n}`, icon: "cart", href: href(`/orders/${n}`), group: "پرش مستقیم" });
      }
      const ticket = t.match(/^t-?(\d{4,})$/i);
      if (ticket && can("tickets.manage")) {
        const n = `T-${ticket[1]}`;
        dynamic.push({ id: "t", label: `باز کردن تیکت ${n}`, icon: "ticket", href: href(`/tickets/${n}`), group: "پرش مستقیم" });
      }
      if (t.length >= 2) {
        const enc = encodeURIComponent(t);
        if (can("orders.view")) dynamic.push({ id: "so", label: `جست‌وجوی «${raw}» در سفارش‌ها`, icon: "search", href: href(`/orders?q=${enc}`), group: "جست‌وجو" });
        if (can("users.view")) dynamic.push({ id: "su", label: `جست‌وجوی «${raw}» در کاربران`, icon: "users", href: href(`/users?q=${enc}`), group: "جست‌وجو" });
        if (can("products.manage")) dynamic.push({ id: "sp", label: `جست‌وجوی «${raw}» در محصولات`, icon: "box", href: href(`/products?q=${enc}`), group: "جست‌وجو" });
        if (can("tickets.manage")) dynamic.push({ id: "st", label: `جست‌وجوی «${raw}» در تیکت‌ها`, icon: "ticket", href: href(`/tickets?q=${enc}`), group: "جست‌وجو" });
      }
    }
    const matched = !lower ? pages : pages.filter((c) => (c.label + " " + (c.hint || "")).toLowerCase().includes(lower));
    return [...dynamic.filter((d) => d.group === "پرش مستقیم"), ...matched, ...dynamic.filter((d) => d.group !== "پرش مستقیم")];
  }, [q, pages, can, href]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter" && items[active]) { e.preventDefault(); onGo(items[active].href); }
    else if (e.key === "Escape") { e.preventDefault(); onClose(); }
  };

  let lastGroup = "";
  return (
    <div className="animate-fade fixed inset-0 z-[60] flex items-start justify-center bg-night-950/45 px-3 pt-[12vh] backdrop-blur-sm"
      role="dialog" aria-modal="true" aria-label="جست‌وجوی سریع" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="animate-console w-full max-w-xl overflow-hidden rounded-2xl bg-surface shadow-[0_30px_80px_-20px_rgb(18_13_43/0.55)] ring-1 ring-ink-950/5" onKeyDown={onKey}>
        <div className="flex items-center gap-3 border-b border-ink-100 px-4">
          <Icon name="search" className="h-5 w-5 shrink-0 text-brand-600" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)}
            className="h-14 w-full bg-transparent text-[15px] text-ink-900 outline-none placeholder:text-ink-400 focus-visible:outline-none"
            placeholder="نام صفحه، شماره سفارش، تیکت یا موبایل…" aria-label="عبارت جست‌وجو"
            role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant={items[active] ? `cmdk-${items[active].id}` : undefined} />
          <span className="kbd shrink-0">Esc</span>
        </div>
        <ul ref={list} id="cmdk-list" role="listbox" className="max-h-[52vh] overflow-y-auto p-2">
          {!items.length && <li className="px-3 py-10 text-center text-sm text-ink-400">نتیجه‌ای پیدا نشد.</li>}
          {items.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : "";
            lastGroup = c.group;
            return (
              <li key={c.id} role="presentation">
                {header && <div className="px-3 pb-1 pt-3 text-[11px] font-bold text-ink-400">{header}</div>}
                <button id={`cmdk-${c.id}`} data-i={i} role="option" aria-selected={i === active} type="button"
                  onMouseMove={() => setActive(i)} onClick={() => onGo(c.href)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right text-sm transition ${i === active ? "bg-brand-50 text-brand-800" : "text-ink-700"}`}>
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${i === active ? "bg-brand-solid text-white" : "bg-ink-50 text-ink-500"}`}>
                    <Icon name={c.icon} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-semibold">{c.label}</span>
                  {i === active && <Icon name="chevron" className="h-4 w-4 shrink-0 text-brand-500" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-ink-100 bg-ink-50/60 px-4 py-2.5 text-[11px] text-ink-500">
          <span className="inline-flex items-center gap-1"><span className="kbd">↑</span><span className="kbd">↓</span>جابه‌جایی</span>
          <span className="inline-flex items-center gap-1"><span className="kbd">Enter</span>باز کردن</span>
          <span className="mr-auto inline-flex items-center gap-1"><span className="kbd">Ctrl</span><span className="kbd">K</span>باز و بسته</span>
        </div>
      </div>
    </div>
  );
}
