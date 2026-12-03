"use client";
import { Switch } from "../Switch";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState } from "react";
import { ApiError, request, type Meta } from "@/lib/api";
import { faDayMonth, faDigits, toman } from "@/lib/format";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { useToast } from "@/components/providers";
import { useAdmin } from "./AdminRoot";
import { navFor } from "./nav";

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
      // Staff actions (approve, answer, decide…) change the sidebar counters — ask them to refresh now.
      window.dispatchEvent(new Event("jb:badges"));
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
export function PageHeader({ title, subtitle, actions, back, icon }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: string; icon?: string }) {
  const { base } = useAdmin();
  const nav = navFor(base, usePathname() || "");
  const ic = icon ?? nav?.item.icon;
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 md:mb-7">
      <div className="flex min-w-0 items-center gap-4">
        {ic && <span className="tile tile-brand hidden h-12 w-12 sm:grid"><Icon name={ic} className="h-[22px] w-[22px]" /></span>}
        <div className="min-w-0">
          {back
            ? <Link href={back} className="mb-1 inline-flex items-center gap-1 text-xs font-bold text-ink-500 transition hover:text-brand-700"><Icon name="chevron" className="h-4 w-4 rotate-180" />بازگشت به {nav?.item.label || "فهرست"}</Link>
            : nav?.group ? <div className="mb-0.5 text-xs font-bold text-brand-600">{nav.group}</div> : null}
          <h1 className="break-words text-xl font-black tracking-tight text-ink-900 md:text-[1.65rem] md:leading-tight">{title}</h1>
          {subtitle && <div className="mt-1 text-sm leading-6 text-ink-500">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, subtitle, icon, actions, children, className = "", pad = true }: {
  title?: React.ReactNode; subtitle?: React.ReactNode; icon?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string; pad?: boolean;
}) {
  return (
    <section className={`card overflow-hidden ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-950/[0.06] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600"><Icon name={icon} className="h-4 w-4" /></span>}
            <div className="min-w-0">
              <h2 className="text-[15px] font-extrabold text-ink-900">{title}</h2>
              {subtitle && <p className="mt-0.5 text-xs text-ink-500">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={pad ? "p-5" : ""}>{children}</div>
    </section>
  );
}

type Tone = "ink" | "brand" | "sun" | "danger" | "mint" | "sky" | "bubble";
const GLOW: Record<Tone, string> = { ink: "bg-ink-400", brand: "bg-brand-500", sun: "bg-sun-500", danger: "bg-danger-500", mint: "bg-mint-500", sky: "bg-sky-clay", bubble: "bg-bubble-500" };

export function Kpi({ label, value, hint, tone = "brand", icon, href }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: Tone; icon?: string; href?: string }) {
  const body = (
    <>
      <span aria-hidden className={`pointer-events-none absolute -left-10 -top-12 h-32 w-32 rounded-full opacity-[0.14] blur-2xl ${GLOW[tone]}`} />
      <div className="relative flex items-start justify-between gap-3">
        <div className="pt-0.5 text-[13px] font-semibold text-ink-500">{label}</div>
        {icon && <span className={`tile tile-${tone} h-10 w-10`}><Icon name={icon} className="h-[18px] w-[18px]" /></span>}
      </div>
      <div className="relative mt-1.5 text-[1.35rem] font-black tracking-tight text-ink-900 md:text-[1.6rem]">{value}</div>
      {hint && <div className="relative mt-1 text-xs leading-5 text-ink-500">{hint}</div>}
      {href && <Icon name="chevron" className="absolute bottom-4 left-4 h-4 w-4 text-ink-300 transition group-hover:-translate-x-0.5 group-hover:text-brand-600" />}
    </>
  );
  const cls = "card group relative block overflow-hidden p-4 md:p-5";
  return href
    ? <Link href={href} className={`${cls} transition hover:-translate-y-0.5 hover:shadow-[0_16px_34px_-16px_rgb(82_48_214/0.35)]`}>{body}</Link>
    : <div className={cls}>{body}</div>;
}

export function Loading() {
  return (
    <div className="grid min-h-[36vh] place-items-center">
      <div className="flex flex-col items-center gap-3 text-xs text-ink-400"><Spinner className="h-7 w-7 text-brand-500" />در حال بارگذاری…</div>
    </div>
  );
}

export function ErrorLine({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-danger-600/15 bg-danger-50/80 p-4 text-sm text-danger-600" role="alert">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface text-danger-600 shadow-sm"><Icon name="alert" className="h-5 w-5" /></span>
      <span className="flex-1 leading-6">{text}</span>
      {onRetry && <button className="btn-outline h-9 px-3 text-xs" onClick={onRetry}><Icon name="refresh" className="h-3.5 w-3.5" />تلاش مجدد</button>}
    </div>
  );
}

export function Empty({ text = "موردی یافت نشد.", icon = "box" }: { text?: string; icon?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-5 py-14 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-ink-50 text-ink-300 ring-1 ring-ink-950/5"><Icon name={icon} className="h-6 w-6" /></span>
      <p className="text-sm text-ink-500">{text}</p>
    </div>
  );
}

// ------------------------------------------------------------------ table
export type Col<T> = { key: string; label: string; render: (row: T) => React.ReactNode; className?: string };
export function DataTable<T>({ rows, cols, rowKey, onRowHref, empty }: { rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string | number; onRowHref?: (r: T) => string; empty?: string }) {
  if (!rows.length) return <Empty text={empty} icon="search" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="bg-ink-50/70 text-right text-[12px] text-ink-500">
            {cols.map((c) => <th key={c.key} scope="col" className={`whitespace-nowrap border-b border-ink-950/[0.06] px-3 py-3 font-bold first:pr-5 last:pl-5 ${c.className || ""}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-950/[0.05]">
          {rows.map((r) => (
            <tr key={rowKey(r)} className="transition-colors hover:bg-brand-50/50">
              {cols.map((c, i) => (
                <td key={c.key} className={`px-3 py-3.5 align-middle first:pr-5 last:pl-5 ${c.className || ""}`}>
                  {onRowHref && i === 0 ? <Link href={onRowHref(r)} className="whitespace-nowrap font-bold text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline">{c.render(r)}</Link> : c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function pageWindow(page: number, pages: number): (number | "…")[] {
  const set = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((p, i) => { if (i && p - sorted[i - 1] > 1) out.push("…"); out.push(p); });
  return out;
}

export function Pager({ meta, onPage }: { meta?: Meta; onPage: (p: number) => void }) {
  if (!meta) return null;
  const info = <span>{faDigits(meta.total)} مورد{meta.pages > 1 && <> · صفحه {faDigits(meta.page)} از {faDigits(meta.pages)}</>}</span>;
  if (meta.pages <= 1) return <div className="border-t border-ink-950/[0.06] px-5 py-3 text-xs text-ink-500">{info}</div>;
  const btn = "grid h-8 min-w-8 place-items-center rounded-lg px-2 text-xs font-bold transition disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-950/[0.06] px-5 py-3 text-xs text-ink-500">
      {info}
      <nav className="flex items-center gap-1" aria-label="صفحه‌بندی">
        <button className={`${btn} text-ink-600 hover:bg-ink-100`} disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="صفحه قبل"><Icon name="chevron" className="h-4 w-4 rotate-180" /></button>
        {pageWindow(meta.page, meta.pages).map((p, i) => p === "…"
          ? <span key={`g${i}`} className="px-1 text-ink-300">…</span>
          : <button key={p} onClick={() => onPage(p)} aria-current={p === meta.page ? "page" : undefined}
              className={`${btn} ${p === meta.page ? "bg-brand-solid text-white shadow-[0_6px_12px_-6px_rgb(101_66_245/0.8)]" : "text-ink-600 hover:bg-ink-100"}`}>{faDigits(p)}</button>)}
        <button className={`${btn} text-ink-600 hover:bg-ink-100`} disabled={meta.page >= meta.pages} onClick={() => onPage(meta.page + 1)} aria-label="صفحه بعد"><Icon name="chevron" className="h-4 w-4" /></button>
      </nav>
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
    <div className="relative w-full sm:w-auto">
      <Icon name="search" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
      <input className="input h-10 w-full pr-9 sm:w-64" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {v && <button type="button" className="absolute left-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-ink-400 hover:bg-ink-100 hover:text-ink-700" onClick={() => setV("")} aria-label="پاک کردن جست‌وجو"><Icon name="x" className="h-3.5 w-3.5" /></button>}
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
    <div className="animate-fade fixed inset-0 z-50 flex items-end justify-center bg-night-950/45 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`animate-rise max-h-[92vh] w-full overflow-y-auto rounded-t-[1.5rem] bg-surface shadow-[0_30px_80px_-20px_rgb(18_13_43/0.5)] ring-1 ring-ink-950/5 sm:rounded-[1.35rem] ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-ink-950/[0.06] bg-surface/95 px-5 py-4 backdrop-blur">
          <h3 className="text-base font-extrabold text-ink-900">{title}</h3>
          <button className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-500 transition hover:bg-ink-100 hover:text-ink-900" onClick={onClose} aria-label="بستن"><Icon name="x" className="h-4 w-4" /></button>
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
          <label htmlFor="confirm-reason" className="label">{reasonLabel}</label>
          <textarea id="confirm-reason" className="input h-24 py-2" value={r} onChange={(e) => setR(e.target.value)} minLength={3} />
        </div>
      )}
      <div className="mt-5 flex gap-2">
        <button className={danger ? "btn bg-danger-solid text-white hover:bg-danger-solid/90" : "btn-primary"} disabled={busy || (reason && r.trim().length < 3)}
          onClick={() => onConfirm(r.trim())}>{busy ? <Spinner /> : confirmLabel}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ form helpers
const NATIVE_FIELDS = new Set(["input", "select", "textarea"]);

/**
 * Labelled form row. A single native input/select/textarea child is wired to the label
 * (id/htmlFor, existing ids are respected); composite children get role="group" +
 * aria-labelledby so screen readers still announce the label.
 */
export function Field({ label, hint, children, className = "" }: { label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  const uid = useId();
  const labelId = `${uid}-l`;
  const hintId = hint ? `${uid}-h` : undefined;
  let control: React.ReactNode = children;
  let forId: string | undefined;
  if (isValidElement(children) && typeof children.type === "string" && NATIVE_FIELDS.has(children.type)) {
    const props = children.props as { id?: string; "aria-describedby"?: string };
    forId = props.id || `${uid}-c`;
    control = cloneElement(children as React.ReactElement<Record<string, unknown>>, {
      id: forId,
      "aria-describedby": [props["aria-describedby"], hintId].filter(Boolean).join(" ") || undefined,
    });
  }
  return (
    <div className={className} {...(forId ? {} : { role: "group", "aria-labelledby": labelId })}>
      <label id={labelId} className="label" htmlFor={forId}>{label}</label>
      {control}
      {hint && <p id={hintId} className="mt-1 text-xs leading-6 text-ink-500">{hint}</p>}
    </div>
  );
}

/** Neumorphic switch (owner-supplied design, styles in globals.css → .jb-switch).
 *  A real checkbox with role="switch" sits on top, so keyboard, focus and screen readers keep working. */
export function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; size?: "sm" | "md" | "lg"; ariaLabel?: string }) {
  return <Switch {...props} />;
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
/** Compact Persian number for chart axes: 2_400_000 → «۲٫۴ میلیون». */
export function compactFa(v: number): string {
  const a = Math.abs(v);
  const f = (n: number, unit: string) => `${faDigits(String(Math.round(n * 10) / 10)).replace(".", "٫")} ${unit}`;
  if (a >= 1e9) return f(v / 1e9, "میلیارد");
  if (a >= 1e6) return f(v / 1e6, "میلیون");
  if (a >= 1e3) return f(v / 1e3, "هزار");
  return faDigits(Math.round(v));
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const r = v / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p;
}

/** Monotone cubic (Fritsch–Carlson): smooth, never overshoots below zero on spiky data. */
function monotonePath(pts: [number, number][]) {
  const n = pts.length;
  if (!n) return "";
  if (n === 1) return `M${pts[0][0]},${pts[0][1]}`;
  const dx: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1); }
  const t: number[] = new Array(n);
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], h = dx[i] / 3;
    d += ` C${(x0 + h).toFixed(1)},${(y0 + t[i] * h).toFixed(1)} ${(x1 - h).toFixed(1)},${(y1 - t[i + 1] * h).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }
  return d;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Responsive area chart: measured in real pixels so labels stay readable in narrow panels. */
export function AreaChart({ points, height = 220, format = (v: number) => faDigits(Math.round(v).toLocaleString("en")), axis = compactFa, subLabel, integer }: {
  points: { label: string; value: number; sub?: number }[]; height?: number; format?: (v: number) => string; axis?: (v: number) => string; subLabel?: string;
  /** Counts (users, orders): keep the four grid steps on whole numbers. */
  integer?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const [ref, measured] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const W = Math.max(260, measured || 0), H = height;
  const padL = 64, padR = 14, padT = 14, padB = 30;
  const hasSub = points.some((p) => p.sub !== undefined);
  const peak = Math.max(1, ...points.map((p) => Math.max(p.value, p.sub ?? 0)));
  const max = integer && peak <= 40 ? Math.max(4, Math.ceil(peak / 4) * 4) : niceMax(peak);
  const n = points.length;
  const x = (i: number) => padL + (i * (W - padL - padR)) / Math.max(1, n - 1);
  const y = (v: number) => padT + (1 - v / max) * (H - padT - padB);
  const line = monotonePath(points.map((p, i) => [x(i), y(p.value)]));
  const area = n ? `${line} L${x(n - 1)},${H - padB} L${x(0)},${H - padB} Z` : "";
  const subLine = hasSub ? monotonePath(points.map((p, i) => [x(i), y(p.sub || 0)])) : "";
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - padL - padR) / 78))));
  const h = hover !== null ? points[hover] : null;
  const tipX = hover !== null ? Math.min(W - 90, Math.max(90, x(hover))) : 0;
  return (
    <div ref={ref} className="relative w-full" dir="ltr" style={{ minHeight: H }}>
      {measured > 0 && (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full select-none" role="img" aria-label="نمودار روند"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const rel = ((e.clientX - r.left) / r.width) * W;
            const i = Math.round(((rel - padL) / (W - padL - padR)) * (n - 1));
            setHover(Math.max(0, Math.min(n - 1, i)));
          }}>
          <defs>
            <linearGradient id={`a${uid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--color-brand-500)" stopOpacity="0.32" />
              <stop offset="100%" stopColor="var(--color-brand-500)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`l${uid}`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0%" stopColor="var(--color-brand-400)" />
              <stop offset="100%" stopColor="var(--color-brand-700)" />
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(max * t)} y2={y(max * t)} stroke="var(--color-ink-100)" strokeDasharray={t ? "3 5" : undefined} />
              <text x={padL - 10} y={y(max * t) + 4} textAnchor="end" fontSize="11" fill="var(--color-ink-400)">{axis(max * t)}</text>
            </g>
          ))}
          <path d={area} fill={`url(#a${uid})`} />
          <path d={line} fill="none" stroke={`url(#l${uid})`} strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" />
          {subLine && <path d={subLine} fill="none" stroke="var(--color-sun-500)" strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round" />}
          {n > 0 && hover === null && <circle cx={x(n - 1)} cy={y(points[n - 1].value)} r="4" fill="var(--color-brand-600)" stroke="white" strokeWidth="2" />}
          {hover !== null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} stroke="var(--color-brand-300)" strokeDasharray="3 3" />
              {hasSub && <circle cx={x(hover)} cy={y(points[hover].sub || 0)} r="4" fill="white" stroke="var(--color-sun-500)" strokeWidth="2" />}
              <circle cx={x(hover)} cy={y(points[hover].value)} r="5.5" fill="white" stroke="var(--color-brand-600)" strokeWidth="2.75" />
            </>
          )}
          {points.map((p, i) => (i % step === 0 || (i === n - 1 && (n - 1) % step > step / 2)) && (
            <text key={i} x={x(i)} y={H - 9} textAnchor="middle" fontSize="11" fill="var(--color-ink-400)">{p.label}</text>
          ))}
        </svg>
      )}
      {h && (
        <div className="pointer-events-none absolute top-0 min-w-[9rem] rounded-xl bg-night-950/95 px-3 py-2 text-xs text-white shadow-xl ring-1 ring-white/10" dir="rtl"
          style={{ left: tipX, transform: "translateX(-50%)" }}>
          <div className="mb-1 font-bold text-ink-200">{h.label}</div>
          <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-400" />{format(h.value)}</div>
          {h.sub !== undefined && <div className="mt-0.5 flex items-center gap-1.5 text-sun-400"><span className="h-2 w-2 rounded-full bg-sun-500" />{subLabel ? `${subLabel}: ` : ""}{format(h.sub)}</div>}
        </div>
      )}
    </div>
  );
}

export function BarList({ rows, format = (v: number) => faDigits(v.toLocaleString("en")), rank = true }: {
  rows: { label: string; value: number; extra?: React.ReactNode }[]; format?: (v: number) => string; rank?: boolean;
}) {
  if (!rows.length) return <Empty text="هنوز داده‌ای ثبت نشده است." icon="chart" />;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3.5">
      {rows.map((r, i) => (
        <li key={r.label}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              {rank && <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md text-[10px] font-black ${i === 0 ? "bg-sun-100 text-sun-700" : "bg-ink-50 text-ink-500"}`}>{faDigits(i + 1)}</span>}
              <span className="truncate font-semibold text-ink-800">{r.label}</span>
            </span>
            <span className="shrink-0 text-xs font-semibold text-ink-600">{format(r.value)} {r.extra}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-ink-100/80">
            <div className="h-full rounded-full bg-gradient-to-l from-brand-400 to-brand-solid transition-[width] duration-700" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const SLICE = ["var(--color-brand-600)", "var(--color-sun-500)", "var(--color-mint-500)", "var(--color-bubble-500)", "var(--color-sky-clay)", "var(--color-ink-400)"];

/** Share-of-total ring with a legend (e.g. payment methods). */
export function DonutChart({ rows, format, centerLabel = "مجموع" }: {
  rows: { label: string; value: number; extra?: React.ReactNode }[]; format: (v: number) => string; centerLabel?: string;
}) {
  const total = rows.reduce((a, r) => a + r.value, 0);
  if (!rows.length || total <= 0) return <Empty text="هنوز داده‌ای ثبت نشده است." icon="chart" />;
  const R = 52, C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <div className="@container">
    <div className="flex flex-col items-center gap-5 @[22rem]:flex-row">
      <div className="relative h-36 w-36 shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" role="img" aria-label="نمودار سهم">
          <circle cx="70" cy="70" r={R} fill="none" stroke="var(--color-ink-100)" strokeWidth="16" />
          {rows.map((r, i) => {
            const len = (r.value / total) * C;
            const el = <circle key={r.label} cx="70" cy="70" r={R} fill="none" stroke={SLICE[i % SLICE.length]} strokeWidth="16"
              strokeDasharray={`${rows.length > 1 ? Math.max(0, len - 2.5) : len} ${C}`} strokeDashoffset={-acc} />;
            acc += len;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 grid place-items-center px-6 text-center">
          <div><div className="text-[11px] text-ink-400">{centerLabel}</div><div className="mt-0.5 text-[13px] font-black leading-5 text-ink-900">{format(total)}</div></div>
        </div>
      </div>
      <ul className="w-full min-w-0 space-y-3 text-sm">
        {rows.map((r, i) => (
          <li key={r.label} className="flex items-start gap-2.5">
            <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: SLICE[i % SLICE.length] }} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2"><span className="truncate font-semibold text-ink-800">{r.label}</span><span className="shrink-0 text-xs font-bold text-ink-600">{faDigits(Math.round((r.value / total) * 100))}٪</span></div>
              <div className="mt-0.5 text-xs text-ink-500">{format(r.value)} {r.extra}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
    </div>
  );
}

/** Vertical columns (e.g. monthly sales); the tallest column is highlighted. */
export function ColumnChart({ rows, format, height = 210 }: { rows: { label: string; value: number; note?: string }[]; format: (v: number) => string; height?: number }) {
  if (!rows.length) return <Empty text="هنوز داده‌ای ثبت نشده است." icon="chart" />;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="flex items-stretch gap-2 sm:gap-3" style={{ height }}>
      {rows.map((r) => {
        const top = r.value === max && r.value > 0;
        return (
          <div key={r.label} className="group flex min-w-0 flex-1 flex-col items-center gap-2" title={`${r.label}: ${format(r.value)}${r.note ? ` · ${r.note}` : ""}`}>
            <div className={`text-[11px] font-bold ${top ? "text-brand-700" : "text-ink-500"}`}>{compactFa(r.value)}</div>
            <div className="flex w-full flex-1 items-end justify-center">
              <div className={`w-full max-w-11 rounded-t-xl rounded-b-md transition-all duration-700 ${top ? "bg-gradient-to-t from-royal-700 to-brand-400 shadow-[0_10px_20px_-10px_rgb(101_66_245/0.8)]" : "bg-gradient-to-t from-brand-300 to-brand-100 group-hover:from-brand-400"}`}
                style={{ height: `${Math.max(3, (r.value / max) * 100)}%` }} />
            </div>
            <div className="w-full truncate text-center text-[11px] font-semibold text-ink-500">{r.label}</div>
          </div>
        );
      })}
    </div>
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
  return <pre className="ltr max-h-64 overflow-auto rounded-xl bg-night-950 p-3 text-left text-[11px] leading-5 text-brand-100">{JSON.stringify(value, null, 2)}</pre>;
}
