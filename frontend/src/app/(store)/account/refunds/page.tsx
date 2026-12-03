"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { REFUND_TONE, type RefundRequest } from "@/components/RefundRequestBox";
import { EmptyState, ErrorBox, Pagination } from "@/components/ui";
import { request } from "@/lib/api";
import { faDateTime, faDigits, toman } from "@/lib/format";

export default function RefundsPage() {
  const [items, setItems] = useState<RefundRequest[] | null>(null);
  const [meta, setMeta] = useState({ pages: 1, window: 7 });
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    request<RefundRequest[]>(`/refund-requests?page=${page}`)
      .then((r) => { setItems(r.data); setMeta({ pages: r.meta?.pages ?? 1, window: Number(r.meta?.window_days ?? 7) }); })
      .catch((e) => setError(e.message));
  }, [page]);
  useEffect(load, [load]);
  useEffect(() => { document.title = "بازگشت وجه و مرجوعی | جی‌بی استور"; }, []);
  return (
    <div>
      <h1 className="mb-2 flex items-center gap-2 text-xl font-black md:text-2xl"><Icon name="refresh" className="h-6 w-6 text-sun-600" /> بازگشت وجه و مرجوعی</h1>
      <p className="mb-5 text-sm leading-7 text-ink-500">
        اگر سفارشی تحویل نشده یا کد تحویل‌شده کار نمی‌کند، از صفحهٔ همان سفارش درخواست بازپرداخت ثبت کنید. سفارش‌های تحویل‌شده تا {faDigits(meta.window)} روز پس از پرداخت قابل درخواست‌اند و مبلغ پس از تأیید به کیف پول برمی‌گردد.
        {" "}<Link href="/returns" className="font-bold text-brand-600">قوانین کامل</Link>
      </p>
      {error ? <ErrorBox text={error} onRetry={load} /> : items === null ? (
        <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="card space-y-3 p-5"><div className="skeleton h-4 w-1/3" /><div className="skeleton h-4 w-2/3" /></div>)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon="refresh" title="درخواست بازپرداختی ندارید" text="برای ثبت درخواست، به جزئیات سفارش موردنظر بروید." action={<Link href="/account/orders" className="btn-primary">سفارش‌های من</Link>} />
      ) : (
        <>
          <ul className="space-y-3">
            {items.map((r) => (
              <li key={r.number} className="card p-4 md:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`chip ${REFUND_TONE[r.status]}`}>{r.status_label}</span>
                  <span className="ltr text-xs font-bold text-ink-500">{r.number}</span>
                  <span className="text-xs text-ink-400">· {faDateTime(r.created_at)}</span>
                  {r.order_number && <Link href={`/account/orders/${r.order_number}`} className="btn-ghost mr-auto h-8 px-3 text-xs">سفارش <span className="ltr">{r.order_number}</span></Link>}
                </div>
                <p className="mt-2 text-sm leading-7 text-ink-600"><b>{r.reason_label}:</b> {r.description}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-400">
                  {r.order_total && <span>مبلغ سفارش: {toman(r.order_total)}</span>}
                  {r.resolved_at && <span>بررسی: {faDateTime(r.resolved_at)}</span>}
                </div>
                {r.admin_note && <p className="mt-3 rounded-xl bg-ink-50 p-3 text-sm text-ink-600"><b>پاسخ فروشگاه:</b> {r.admin_note}</p>}
                {r.status === "approved" && <Link href="/account/wallet" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-mint-600"><Icon name="wallet" className="h-4 w-4" /> مشاهدهٔ کیف پول</Link>}
              </li>
            ))}
          </ul>
          <Pagination page={page} pages={meta.pages} onChange={setPage} />
        </>
      )}
    </div>
  );
}
