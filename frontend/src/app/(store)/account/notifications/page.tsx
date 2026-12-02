"use client";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/components/providers";
import { EmptyState, ErrorBox, Pagination } from "@/components/ui";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type { Notification } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const { refresh } = useSession();
  const { data, meta, error, reload } = useApi<Notification[]>(`/notifications?page=${page}&page_size=20`);
  const unread = Number(meta?.unread || 0);
  const readAll = async () => { await api("/notifications/read-all", { method: "POST" }); reload(); refresh(); };
  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-2xl font-black">اعلان‌ها</h1>
        {unread > 0 && <button onClick={readAll} className="btn-ghost text-brand-600">علامت‌گذاری همه به‌عنوان خوانده‌شده</button>}
      </div>
      {error ? <ErrorBox text={error} onRetry={reload} />
        : !data ? <div className="card h-56 animate-pulse" />
        : data.length === 0 ? <EmptyState icon="bell" title="اعلانی ندارید" />
        : (
          <div className="card divide-y divide-ink-100 overflow-hidden">
            {data.map((n) => {
              const inner = (
                <div className="flex gap-4 px-5 py-4">
                  <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${n.read ? "bg-ink-200" : "bg-brand-500"}`} />
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm ${n.read ? "text-ink-700" : "font-bold"}`}>{n.title}</div>
                    <div className="mt-1 text-sm leading-6 text-ink-500">{n.body}</div>
                  </div>
                  <span className="shrink-0 text-xs text-ink-400">{timeAgo(n.created_at)}</span>
                </div>
              );
              return n.link && n.link.startsWith("/") ? <Link key={n.id} href={n.link} className="block hover:bg-ink-50">{inner}</Link> : <div key={n.id}>{inner}</div>;
            })}
          </div>
        )}
      {meta && <Pagination page={page} pages={meta.pages} onChange={setPage} />}
    </div>
  );
}
