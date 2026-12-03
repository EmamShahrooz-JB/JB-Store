"use client";
import { useState } from "react";
import Link from "next/link";
import { faDigits, toman } from "@/lib/format";
import { Icon, hasIcon } from "./Icon";

export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-[2.5px] border-current border-l-transparent ${className}`} role="status" aria-label="در حال بارگذاری" />;
}

/** Clay "jelly" loader: three bouncing balls. */
export function PageLoader() {
  return (
    <div className="grid min-h-[40vh] place-items-center" role="status" aria-label="در حال بارگذاری">
      <div className="flex items-end gap-2.5">
        {["from-brand-400 to-brand-solid", "from-bubble-500 to-danger-500", "from-sun-400 to-sun-500"].map((g, i) => (
          <span key={i} className={`h-5 w-5 rounded-full bg-gradient-to-b ${g} shadow-[0_8px_12px_-4px_rgb(82_48_214/0.45),inset_0_2px_3px_rgb(255_255_255/0.6)] animate-bounce`} style={{ animationDelay: `${i * 0.15}s` }} />
        ))}
      </div>
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="card overflow-hidden">
      <div className="skeleton aspect-[4/3] rounded-none" />
      <div className="space-y-3 p-4">
        <div className="skeleton h-3 w-1/3" />
        <div className="skeleton h-4 w-5/6" />
        <div className="skeleton h-4 w-2/3" />
        <div className="skeleton mt-4 h-6 w-1/2" />
      </div>
    </div>
  );
}

export function Price({ value, compare, size = "md" }: { value: string | null; compare?: string | null; size?: "sm" | "md" | "lg" }) {
  if (value === null) return <span className="text-sm font-medium text-ink-400">ناموجود</span>;
  const big = size === "lg" ? "text-2xl" : size === "sm" ? "text-sm" : "text-base";
  return (
    <span className="inline-flex flex-col items-start leading-tight">
      {compare && <span className="text-xs text-ink-400 line-through decoration-danger-600/60">{toman(compare, false)}</span>}
      <span className={`${big} font-extrabold text-ink-900`}>
        {toman(value, false)} <span className="text-xs font-medium text-ink-500">تومان</span>
      </span>
    </span>
  );
}

export function EmptyState({ icon = "box", title, text, action }: { icon?: string; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="card animate-rise flex flex-col items-center px-6 py-14 text-center">
      <span className="clay-icon mb-5 h-20 w-20 animate-float bg-gradient-to-br from-brand-50 to-brand-100 text-brand-600">
        <Icon name={icon} className="h-9 w-9" />
      </span>
      <h3 className="text-lg font-extrabold">{title}</h3>
      {text && <p className="mt-2 max-w-sm text-sm leading-7 text-ink-500">{text}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="animate-rise flex items-start gap-3 rounded-3xl bg-gradient-to-br from-danger-50 to-surface p-4 text-sm text-danger-600 shadow-[var(--shadow-soft)]">
      <span className="clay-icon h-10 w-10 bg-surface"><Icon name="alert" className="h-5 w-5" /></span>
      <div className="flex-1 self-center leading-7">{text}</div>
      {onRetry && <button onClick={onRetry} className="btn-danger h-9 self-center px-3 text-xs">تلاش مجدد</button>}
    </div>
  );
}

const STATUS_STYLE: Record<string, string> = {
  pending_payment: "bg-sun-100 text-sun-700",
  paid: "bg-mint-100 text-mint-600",
  processing: "bg-sky-100 text-sky-700",
  submitted_to_provider: "bg-indigo-100 text-indigo-700",
  completed: "bg-mint-100 text-mint-600",
  failed: "bg-danger-50 text-danger-600",
  cancelled: "bg-ink-100 text-ink-500",
  refund_pending: "bg-amber-100 text-amber-700",
  refunded: "bg-violet-100 text-violet-700",
  open: "bg-sky-100 text-sky-700",
  waiting: "bg-sun-100 text-sun-700",
  answered: "bg-mint-100 text-mint-600",
  closed: "bg-ink-100 text-ink-500",
  succeeded: "bg-mint-100 text-mint-600",
  pending: "bg-sun-100 text-sun-700",
  approved: "bg-mint-100 text-mint-600",
  paid_out: "bg-brand-100 text-brand-800",
  rejected: "bg-danger-50 text-danger-600",
  reversed: "bg-ink-100 text-ink-500",
};

export const TICKET_STATUS_FA: Record<string, string> = { open: "باز", waiting: "در انتظار پاسخ پشتیبانی", answered: "پاسخ داده شد", closed: "بسته" };

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <span className={`chip ${STATUS_STYLE[status] || "bg-ink-100 text-ink-600"}`}>{label || status}</span>;
}

export function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav className="mt-8 flex items-center justify-center gap-3" aria-label="صفحه‌بندی">
      <button className="btn-outline h-10 px-4" disabled={page <= 1} onClick={() => onChange(page - 1)}>قبلی</button>
      <span className="clay-in px-4 py-2 text-sm font-semibold text-ink-600">صفحه {faDigits(page)} از {faDigits(pages)}</span>
      <button className="btn-outline h-10 px-4" disabled={page >= pages} onClick={() => onChange(page + 1)}>بعدی</button>
    </nav>
  );
}

export function SectionTitle({ title, href, subtitle }: { title: string; href?: string; subtitle?: string }) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <div className="flex items-center gap-3">
        <span className="h-9 w-2.5 rounded-full bg-gradient-to-b from-brand-400 to-bubble-500 shadow-[0_6px_10px_-4px_rgb(101_66_245/0.6),inset_0_1px_2px_rgb(255_255_255/0.6)]" aria-hidden="true" />
        <div>
          <h2 className="text-xl font-black text-ink-900 md:text-2xl">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}
        </div>
      </div>
      {href && (
        <Link href={href} className="btn-outline h-10 shrink-0 px-4 text-xs">
          مشاهده همه <Icon name="chevron" className="h-4 w-4" />
        </Link>
      )}
    </div>
  );
}

export function CopyButton({ text, label = "کپی" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn-ghost h-8 px-2 text-xs"
      onClick={() => {
        navigator.clipboard?.writeText(text).catch(() => {});
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}>
      <Icon name={done ? "check" : "copy"} className={`h-4 w-4 ${done ? "animate-pop text-mint-600" : ""}`} /> {done ? "کپی شد" : label}
    </button>
  );
}

/** Category glyph: renders an SVG icon when `icon` is a known icon name, otherwise the raw text (emoji / letter). */
export function CatIcon({ icon, name, className = "h-7 w-7" }: { icon: string | null; name: string; className?: string }) {
  return hasIcon(icon) ? <Icon name={icon as string} className={className} /> : <>{icon || name.charAt(0)}</>;
}

/** Themed confirmation dialog (replaces the browser's native confirm()). Esc / backdrop click cancels. */
export function ConfirmDialog({ open, title, text, confirmLabel = "تأیید", cancelLabel = "انصراف", danger = false, busy = false, onConfirm, onCancel }: {
  open: boolean; title: string; text?: React.ReactNode; confirmLabel?: string; cancelLabel?: string; danger?: boolean; busy?: boolean;
  onConfirm: () => void; onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-night-900/40 p-4 backdrop-blur-sm" onClick={() => !busy && onCancel()}
      onKeyDown={(e) => { if (e.key === "Escape" && !busy) onCancel(); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" className="card animate-pop w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
        <div className={`clay-icon mb-4 h-12 w-12 ${danger ? "bg-danger-50 text-danger-600" : "bg-brand-50 text-brand-600"}`}><Icon name={danger ? "alert" : "info"} className="h-6 w-6" /></div>
        <h2 id="confirm-title" className="text-lg font-black">{title}</h2>
        {text && <div className="mt-2 text-sm leading-7 text-ink-500">{text}</div>}
        <div className="mt-6 flex gap-2">
          <button autoFocus className={`${danger ? "btn-danger" : "btn-primary"} h-11 flex-1`} disabled={busy} onClick={onConfirm}>{busy ? <Spinner /> : confirmLabel}</button>
          <button className="btn-ghost h-11 flex-1" disabled={busy} onClick={onCancel}>{cancelLabel}</button>
        </div>
      </div>
    </div>
  );
}
