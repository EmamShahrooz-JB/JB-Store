"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, request, type Meta } from "@/lib/api";
import { faDayMonth, faDigits, toman } from "@/lib/format";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { useToast } from "@/components/providers";

// ------------------------------------------------------------------ data
function maybeReauth(e: unknown) {
  if (e instanceof ApiError && (e.status === 401 || e.code === "mfa_required" || e.code === "mfa_setup_required")) {
    window.dispatchEvent(new Event("jb-admin-reauth"));
  }
}

/** GET loader for admin endpoints (path relative to /api/v1). Pass null to skip. */
export function useAdminData<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [meta, setMeta] = useState<Meta | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const my = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const r = await request<T>(path);
      if (my !== seq.current) return;
      setData(r.data);
      setMeta(r.meta);
    } catch (e) {
      if (my !== seq.current) return;
      maybeReauth(e);
      setError((e as Error).message);
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { data, meta, error, loading, reload: load, setData };
}

/** Mutation runner with toast + re-auth handling. Returns the result or undefined on failure. */
/** Persian label for an API validation field path (e.g. "banners.0.link" → "بنر ۱ › لینک"). */
const FIELD_FA: Record<string, string> = {
  min_topup_toman: "حداقل شارژ", max_topup_toman: "حداکثر شارژ", default_profit_percent: "درصد سود پیش‌فرض",
  global_fee_toman: "کارمزد سراسری", tax_percent: "درصد مالیات", rounding_step_toman: "گام گرد کردن",
  max_fulfillment_attempts: "حداکثر تلاش", default_commission_percent: "درصد کمیسیون", min_payout_toman: "حداقل تسویه",
  cookie_days: "اعتبار لینک ارجاع", points_per_10000_toman: "امتیاز هر ۱۰٬۰۰۰ تومان", point_value_toman: "ارزش امتیاز",
  min_redeem_points: "حداقل امتیاز استفاده", max_redeem_percent: "سقف استفاده از امتیاز", tiers: "سطوح", min_points: "حداقل امتیاز",
  multiplier: "ضریب", banners: "بنر", link: "لینک", image_url: "تصویر", title: "عنوان", subtitle: "زیرعنوان", body: "متن",
  contact: "تماس", email: "ایمیل", phone: "تلفن", telegram: "تلگرام", bale: "بله", pages: "صفحه", code: "کد", amount: "مبلغ",
  cost_price: "بهای خرید", fixed_price: "قیمت ثابت", profit_percent: "درصد سود", discount_percent: "درصد تخفیف", stock: "موجودی",
  value: "مقدار", reason: "دلیل", slug: "نامک",
};
export function fieldLabel(path: string): string {
  return path.split(".").map((p) => (/^\d+$/.test(p) ? String(Number(p) + 1).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]) : FIELD_FA[p] || p)).join(" › ");
}

export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const r = await fn();
      if (success) toast("success", success);
      return r;
    } catch (e) {
      maybeReauth(e);
      const err = e as ApiError;
      const extra = Array.isArray(err.details)
        ? (err.details as { field?: string; message: string }[]).filter((d) => d && d.message && !err.message.includes(d.message))
            .slice(0, 4).map((d) => (d.field ? `${fieldLabel(d.field)}: ` : "") + d.message)
        : [];
      const detail = extra.length ? " — " + extra.join("، ") : "";
      toast("error", err.message + detail);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [toast]);
  return { run, busy };
}

export function qs(params: Record<string, string | number | boolean | null | undefined>) {
  const u = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "") u.set(k, String(v)); });
  const s = u.toString();
  return s ? "?" + s : "";
}

export function newRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));
}

/** URL-synced filters so lists are shareable/bookmarkable and survive back navigation. */
export function useUrlFilters<K extends string>(keys: readonly K[]) {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const values = Object.fromEntries(keys.map((k) => [k, sp.get(k) || ""])) as Record<K, string>;
  const set = useCallback((patch: Partial<Record<K, string>>) => {
    const u = new URLSearchParams(sp.toString());
    Object.entries(patch).forEach(([k, v]) => (v ? u.set(k, v as string) : u.delete(k)));
    if (!("page" in patch)) u.delete("page");
    router.replace(`${pathname}${u.toString() ? "?" + u : ""}`, { scroll: false });
  }, [sp, router, pathname]);
  return [values, set] as const;
}

// ------------------------------------------------------------------ layout pieces
export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && <Link href={back} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-ink-800"><Icon name="chevron" className="h-4 w-4 rotate-180" />بازگشت</Link>}
        <h1 className="text-2xl font-black text-ink-900">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-ink-500">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, actions, children, className = "", pad = true }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card overflow-hidden ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-5 py-3.5">
          <h2 className="text-sm font-extrabold text-ink-800">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={pad ? "p-5" : ""}>{children}</div>
    </section>
  );
}

export function Kpi({ label, value, hint, tone = "ink", icon }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "ink" | "brand" | "sun" | "danger"; icon?: string }) {
  const tones = { ink: "bg-ink-100 text-ink-700", brand: "bg-brand-50 text-brand-700", sun: "bg-sun-100 text-sun-600", danger: "bg-danger-50 text-danger-600" };
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="text-xs font-medium text-ink-500">{label}</div>
        {icon && <span className={`grid h-8 w-8 place-items-center rounded-lg ${tones[tone]}`}><Icon name={icon} className="h-4 w-4" /></span>}
      </div>
      <div className="mt-2 text-xl font-black text-ink-900">{value}</div>
      {hint && <div className="mt-1 text-xs text-ink-500">{hint}</div>}
    </div>
  );
}

export function Loading() {
  return <div className="grid min-h-[30vh] place-items-center text-brand-600"><Spinner className="h-7 w-7" /></div>;
}

export function ErrorLine({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-danger-600/20 bg-danger-50 p-4 text-sm text-danger-600">
      <Icon name="alert" className="h-5 w-5 shrink-0" /><span className="flex-1">{text}</span>
      {onRetry && <button className="font-bold underline" onClick={onRetry}>تلاش مجدد</button>}
    </div>
  );
}

export function Empty({ text = "موردی یافت نشد." }: { text?: string }) {
  return <div className="px-5 py-12 text-center text-sm text-ink-400">{text}</div>;
}

// ------------------------------------------------------------------ table
export type Col<T> = { key: string; label: string; render: (row: T) => React.ReactNode; className?: string };
export function DataTable<T>({ rows, cols, rowKey, onRowHref, empty }: { rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string | number; onRowHref?: (r: T) => string; empty?: string }) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-ink-100 bg-ink-50/60 text-right text-xs text-ink-500">
            {cols.map((c) => <th key={c.key} className={`whitespace-nowrap px-4 py-3 font-semibold ${c.className || ""}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.map((r) => (
            <tr key={rowKey(r)} className="transition hover:bg-ink-50/70">
              {cols.map((c, i) => (
                <td key={c.key} className={`px-4 py-3 align-middle ${c.className || ""}`}>
                  {onRowHref && i === 0 ? <Link href={onRowHref(r)} className="font-bold text-brand-700 hover:underline">{c.render(r)}</Link> : c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ meta, onPage }: { meta?: Meta; onPage: (p: number) => void }) {
  if (!meta || meta.pages <= 1) return meta ? <div className="border-t border-ink-100 px-5 py-3 text-xs text-ink-500">{faDigits(meta.total)} مورد</div> : null;
  return (
    <div className="flex items-center justify-between gap-2 border-t border-ink-100 px-5 py-3 text-xs text-ink-500">
      <span>{faDigits(meta.total)} مورد · صفحه {faDigits(meta.page)} از {faDigits(meta.pages)}</span>
      <div className="flex gap-1.5">
        <button className="btn-outline h-8 px-3 text-xs" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>قبلی</button>
        <button className="btn-outline h-8 px-3 text-xs" disabled={meta.page >= meta.pages} onClick={() => onPage(meta.page + 1)}>بعدی</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ filters
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    const t = setTimeout(() => { if (v !== value) onChange(v); }, 400);
    return () => clearTimeout(t);
  }, [v, value, onChange]);
  return (
    <div className="relative">
      <Icon name="search" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
      <input className="input h-10 w-64 pr-9" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </div>
  );
}

export function Select({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string }) {
  return (
    <select className="input h-10 w-auto min-w-36" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

// ------------------------------------------------------------------ dialogs
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`animate-rise max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-[var(--shadow-lift)] sm:rounded-3xl ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-ink-100 bg-white px-5 py-4">
          <h3 className="font-extrabold">{title}</h3>
          <button className="btn-ghost h-8 w-8 p-0" onClick={onClose} aria-label="بستن"><Icon name="x" className="h-4 w-4" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/** Confirmation dialog for consequential actions; optionally collects a mandatory reason (stored in the audit log). */
export function ConfirmAction({ open, onClose, title, text, confirmLabel, danger, reason, reasonLabel = "دلیل (در لاگ ممیزی ثبت می‌شود)", onConfirm, busy }: {
  open: boolean; onClose: () => void; title: string; text?: React.ReactNode; confirmLabel: string; danger?: boolean; reason?: boolean; reasonLabel?: string;
  onConfirm: (reason: string) => void; busy?: boolean;
}) {
  const [r, setR] = useState("");
  useEffect(() => { if (open) setR(""); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {text && <div className="text-sm leading-7 text-ink-600">{text}</div>}
      {reason && (
        <div className="mt-4">
          <label className="label">{reasonLabel}</label>
          <textarea className="input h-24 py-2" value={r} onChange={(e) => setR(e.target.value)} minLength={3} />
        </div>
      )}
      <div className="mt-5 flex gap-2">
        <button className={danger ? "btn bg-danger-600 text-white hover:bg-danger-600/90" : "btn-primary"} disabled={busy || (reason && r.trim().length < 3)}
          onClick={() => onConfirm(r.trim())}>{busy ? <Spinner /> : confirmLabel}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ form helpers
export function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="label">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs leading-6 text-ink-400">{hint}</p>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={`inline-flex cursor-pointer select-none items-center gap-2.5 text-sm ${disabled ? "opacity-50" : ""}`}>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-brand-600" : "bg-ink-200"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "right-0.5" : "right-[22px]"}`} />
      </button>
      {label}
    </label>
  );
}

export function Money({ v, unit = true }: { v: string | number | null | undefined; unit?: boolean }) {
  if (v === null || v === undefined || v === "") return <span className="text-ink-300">—</span>;
  return <span className="whitespace-nowrap font-semibold">{toman(v, unit)}</span>;
}

export function Yes({ v }: { v: boolean }) {
  return v ? <span className="chip bg-brand-50 text-brand-700">فعال</span> : <span className="chip bg-ink-100 text-ink-500">غیرفعال</span>;
}

/** Export buttons: plain GET links (cookie-authenticated, attachment response) — the backend audits every export. */
export function ExportButtons({ url }: { url: (fmt: "xlsx" | "csv") => string }) {
  return (
    <div className="flex gap-1.5">
      <a className="btn-outline h-10 px-3 text-xs" href={url("xlsx")}><Icon name="download" className="h-4 w-4" />Excel</a>
      <a className="btn-outline h-10 px-3 text-xs" href={url("csv")}><Icon name="download" className="h-4 w-4" />CSV</a>
    </div>
  );
}

// ------------------------------------------------------------------ charts (dependency-free SVG)
export function AreaChart({ points, height = 200, format = (v: number) => faDigits(Math.round(v).toLocaleString("en")) }: {
  points: { label: string; value: number; sub?: number }[]; height?: number; format?: (v: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720, H = height, P = 28;
  const max = Math.max(1, ...points.map((p) => p.value));
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, points.length - 1);
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const area = points.length ? `${line} L${x(points.length - 1)},${H - P} L${x(0)},${H - P} Z` : "";
  const subLine = points.some((p) => p.sub !== undefined)
    ? points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.sub || 0).toFixed(1)}`).join(" ") : "";
  const h = hover !== null ? points[hover] : null;
  return (
    <div className="relative" dir="ltr">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="نمودار"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const rel = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((rel - P) / (W - 2 * P)) * (points.length - 1));
          setHover(Math.max(0, Math.min(points.length - 1, i)));
        }}>
        <defs>
          <linearGradient id="jbArea" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--color-brand-500)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-brand-500)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((t) => <line key={t} x1={P} x2={W - P} y1={y(max * t)} y2={y(max * t)} stroke="var(--color-ink-100)" strokeDasharray="4 4" />)}
        <path d={area} fill="url(#jbArea)" />
        <path d={line} fill="none" stroke="var(--color-brand-600)" strokeWidth="2.5" strokeLinejoin="round" />
        {subLine && <path d={subLine} fill="none" stroke="var(--color-sun-500)" strokeWidth="2" strokeDasharray="5 4" />}
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={P / 2} y2={H - P} stroke="var(--color-ink-300)" />
            <circle cx={x(hover)} cy={y(points[hover].value)} r="5" fill="white" stroke="var(--color-brand-600)" strokeWidth="2.5" />
          </>
        )}
        {points.map((p, i) => (i % Math.ceil(points.length / 8) === 0 || i === points.length - 1) && (
          <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--color-ink-400)">{p.label}</text>
        ))}
      </svg>
      {h && (
        <div className="pointer-events-none absolute top-1 rounded-xl bg-ink-900 px-3 py-2 text-xs text-white shadow-lg" dir="rtl"
          style={{ left: `${(x(hover!) / W) * 100}%`, transform: "translateX(-50%)" }}>
          <div className="font-bold">{h.label}</div>
          <div>{format(h.value)}</div>
          {h.sub !== undefined && <div className="text-sun-500">{format(h.sub)}</div>}
        </div>
      )}
    </div>
  );
}

export function BarList({ rows, format = (v: number) => faDigits(v.toLocaleString("en")) }: { rows: { label: string; value: number; extra?: React.ReactNode }[]; format?: (v: number) => string }) {
  if (!rows.length) return <Empty text="هنوز داده‌ای ثبت نشده است." />;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="mb-1 flex items-center justify-between gap-2 text-sm">
            <span className="truncate font-medium text-ink-800">{r.label}</span>
            <span className="shrink-0 text-xs text-ink-500">{format(r.value)} {r.extra}</span>
          </div>
          <div className="h-2 rounded-full bg-ink-100"><div className="h-2 rounded-full bg-brand-500" style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** Fill missing days so charts show a continuous range ending today (Tehran dates as YYYY-MM-DD). */
export function fillDays<T extends { date: string }>(rows: T[], days: number, pick: (r: T | undefined) => { value: number; sub?: number }) {
  const map = new Map(rows.map((r) => [r.date, r]));
  const out: { label: string; value: number; sub?: number }[] = [];
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Tehran" }));
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    out.push({ label: faDayMonth(key), ...pick(map.get(key)) });
  }
  return out;
}

export function Json({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-ink-300">—</span>;
  return <pre className="ltr max-h-64 overflow-auto rounded-xl bg-ink-950 p-3 text-left text-[11px] leading-5 text-brand-100">{JSON.stringify(value, null, 2)}</pre>;
}
