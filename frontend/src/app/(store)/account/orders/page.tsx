"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { OrderRow } from "@/components/OrderRow";
import { EmptyState, ErrorBox, PageLoader, Pagination } from "@/components/ui";
import { faDigits } from "@/lib/format";
import type { Order } from "@/lib/types";
import { useApi } from "@/lib/useApi";

type Group = "" | "pending" | "processing" | "completed" | "cancelled" | "refunds";
const TABS: { k: Group; label: string; empty: string }[] = [
  { k: "", label: "همه", empty: "هنوز سفارشی ثبت نکرده‌اید" },
  { k: "pending", label: "در انتظار پرداخت", empty: "سفارش پرداخت‌نشده‌ای ندارید" },
  { k: "processing", label: "در حال پردازش", empty: "سفارشی در حال پردازش نیست" },
  { k: "completed", label: "تکمیل‌شده", empty: "هنوز سفارش تکمیل‌شده‌ای ندارید" },
  { k: "cancelled", label: "لغوشده و ناموفق", empty: "سفارش لغوشده‌ای ندارید" },
  { k: "refunds", label: "بازپرداخت", empty: "سفارش بازپرداخت‌شده‌ای ندارید" },
];

function Orders() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const group = (TABS.find((t) => t.k === sp.get("status"))?.k || "") as Group;
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const counts = useApi<Record<string, number>>("/orders/counts");
  const { data, meta, error, reload } = useApi<Order[]>(`/orders?page=${page}&page_size=15${group ? `&group=${group}` : ""}`);
  const go = (g: Group, p = 1) => {
    const q = new URLSearchParams();
    if (g) q.set("status", g);
    if (p > 1) q.set("page", String(p));
    router.replace(`${path}${q.size ? `?${q}` : ""}`, { scroll: false });
  };
  const tab = TABS.find((t) => t.k === group)!;
  return (
    <div>
      <h1 className="mb-5 text-2xl font-black">سفارش‌های من</h1>
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1 scrollbar-none" role="tablist" aria-label="وضعیت سفارش">
        {TABS.map((t) => {
          const n = counts.data?.[t.k || "all"];
          if (t.k === "refunds" && !n) return null;
          const on = group === t.k;
          return (
            <button key={t.k} role="tab" aria-selected={on} onClick={() => go(t.k)}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm transition ${on ? "bg-inverse font-semibold text-on-inverse shadow-md" : "bg-surface text-ink-600 ring-1 ring-ink-100 hover:text-brand-700"}`}>
              {t.label}
              {typeof n === "number" && n > 0 && <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold ${on ? "bg-white/20" : "bg-ink-50 text-ink-500"}`}>{faDigits(n)}</span>}
            </button>
          );
        })}
      </div>
      {error ? <ErrorBox text={error} onRetry={reload} />
        : !data ? <div className="card h-64 animate-pulse" />
        : data.length === 0 ? <EmptyState title={tab.empty} text={group ? "سفارش‌های دیگر را در تب «همه» ببینید." : "اولین خرید خود را از میان محصولات دیجیتال انجام دهید."}
            action={group ? <button onClick={() => go("")} className="btn-outline">همهٔ سفارش‌ها</button> : <Link href="/products" className="btn-primary">مشاهده محصولات</Link>} />
        : <div className="card divide-y divide-ink-100 overflow-hidden">{data.map((o) => <OrderRow key={o.number} o={o} />)}</div>}
      {meta && <Pagination page={page} pages={meta.pages} onChange={(p) => go(group, p)} />}
    </div>
  );
}

export default function OrdersPage() {
  return <Suspense fallback={<PageLoader />}><Orders /></Suspense>;
}
