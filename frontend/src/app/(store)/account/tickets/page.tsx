"use client";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { EmptyState, ErrorBox, Pagination, StatusBadge, TICKET_STATUS_FA } from "@/components/ui";
import { faDigits, timeAgo } from "@/lib/format";
import type { Ticket } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function TicketsPage() {
  const [page, setPage] = useState(1);
  const { data, meta, error, reload } = useApi<Ticket[]>(`/tickets?page=${page}&page_size=15`);
  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-2xl font-black">پشتیبانی</h1>
        <Link href="/account/tickets/new" className="btn-primary"><Icon name="plus" className="h-4 w-4" /> تیکت جدید</Link>
      </div>
      {error ? <ErrorBox text={error} onRetry={reload} />
        : !data ? <div className="card h-56 animate-pulse" />
        : data.length === 0 ? <EmptyState icon="ticket" title="تیکتی ندارید" text="هر سؤال یا مشکلی داشتید، تیم پشتیبانی پاسخ‌گوی شماست."
          action={<Link href="/account/tickets/new" className="btn-primary">ارسال اولین تیکت</Link>} />
        : (
          <div className="card divide-y divide-ink-100 overflow-hidden">
            {data.map((t) => (
              <Link key={t.number} href={`/account/tickets/${t.number}`} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-5 py-4 hover:bg-ink-50">
                <span className="ltr text-xs text-ink-400">#{faDigits(t.number)}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{t.subject}</span>
                <span className="text-xs text-ink-400">{timeAgo(t.updated_at)}</span>
                <StatusBadge status={t.status} label={TICKET_STATUS_FA[t.status]} />
              </Link>
            ))}
          </div>
        )}
      {meta && <Pagination page={page} pages={meta.pages} onChange={setPage} />}
    </div>
  );
}
