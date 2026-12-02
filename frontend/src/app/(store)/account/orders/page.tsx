"use client";
import Link from "next/link";
import { useState } from "react";
import { OrderRow } from "@/components/OrderRow";
import { EmptyState, ErrorBox, Pagination } from "@/components/ui";
import type { Order } from "@/lib/types";
import { useApi } from "@/lib/useApi";

const FILTERS = [["", "همه"], ["pending_payment", "در انتظار پرداخت"], ["processing", "در حال پردازش"], ["completed", "تکمیل‌شده"], ["refunded", "بازپرداخت‌شده"], ["cancelled", "لغوشده"]];

export default function OrdersPage() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { data, meta, error, reload } = useApi<Order[]>(`/orders?page=${page}&page_size=15${status ? `&status=${status}` : ""}`);
  return (
    <div>
      <h1 className="mb-5 text-2xl font-black">سفارش‌های من</h1>
      <div className="mb-4 flex gap-2 overflow-x-auto scrollbar-none">
        {FILTERS.map(([k, l]) => (
          <button key={k} onClick={() => { setStatus(k); setPage(1); }}
            className={`whitespace-nowrap rounded-xl px-3.5 py-2 text-sm ${status === k ? "bg-ink-900 font-semibold text-white" : "bg-white text-ink-600 ring-1 ring-ink-100"}`}>{l}</button>
        ))}
      </div>
      {error ? <ErrorBox text={error} onRetry={reload} />
        : !data ? <div className="card h-64 animate-pulse" />
        : data.length === 0 ? <EmptyState title="سفارشی یافت نشد" action={<Link href="/products" className="btn-primary">مشاهده محصولات</Link>} />
        : <div className="card divide-y divide-ink-100 overflow-hidden">{data.map((o) => <OrderRow key={o.number} o={o} />)}</div>}
      {meta && <Pagination page={page} pages={meta.pages} onChange={setPage} />}
    </div>
  );
}
