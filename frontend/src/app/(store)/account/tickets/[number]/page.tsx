"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Stars } from "@/components/Stars";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/providers";
import { ErrorBox, PageLoader, Spinner, StatusBadge, TICKET_STATUS_FA } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits } from "@/lib/format";
import type { Ticket, TicketMessage } from "@/lib/types";

type Detail = Ticket & { messages: TicketMessage[] };

export default function TicketDetailPage() {
  const { number } = useParams<{ number: string }>();
  const toast = useToast();
  const [t, setT] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try { setT(await api<Detail>(`/tickets/${number}`)); } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { load(); }, [number]);

  const reply = async (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.set("body", body.trim());
    if (file) fd.set("attachment", file);
    setBusy(true);
    try {
      await api(`/tickets/${number}/messages`, { form: fd });
      setBody("");
      setFile(null);
      await load();
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const close = async () => {
    try { await api(`/tickets/${number}/close`, { method: "POST" }); load(); } catch (e) { toast("error", (e as Error).message); }
  };
  const rate = async (rating: number) => {
    try { await api(`/tickets/${number}/rate`, { body: { rating } }); toast("success", "از بازخورد شما سپاسگزاریم."); load(); }
    catch (e) { toast("error", (e as Error).message); }
  };

  if (error) return <ErrorBox text={error} onRetry={load} />;
  if (!t) return <PageLoader />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/account/tickets" className="btn-ghost h-9 w-9 px-0" aria-label="بازگشت"><Icon name="chevron" className="h-5 w-5 rotate-180" /></Link>
        <h1 className="text-xl font-black">{t.subject}</h1>
        <StatusBadge status={t.status} label={TICKET_STATUS_FA[t.status]} />
        <span className="ltr mr-auto text-xs text-ink-400">#{faDigits(t.number)}</span>
      </div>
      <div className="space-y-3">
        {t.messages.map((m) => {
          const mine = m.sender_type === "user";
          return (
            <div key={m.id} className={`flex ${mine ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[85%] rounded-3xl px-5 py-4 ${mine ? "rounded-tr-md bg-surface ring-1 ring-ink-100" : m.sender_type === "system" ? "bg-ink-100 text-ink-600" : "on-dark rounded-tl-md bg-night-900 text-white"}`}>
                <div className={`mb-1 text-xs ${mine ? "text-ink-400" : "text-ink-300"}`}>{mine ? "شما" : m.sender_type === "system" ? "سیستم" : "پشتیبانی جی‌بی استور"} · {faDateTime(m.created_at)}</div>
                <div className="whitespace-pre-line text-sm leading-7">{m.body}</div>
                {m.attachment && (
                  <a href={`/api/v1/tickets/${t.number}/attachments/${m.attachment.id}`} target="_blank" rel="noopener"
                    className={`mt-3 inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${mine ? "bg-ink-50 text-ink-700" : "bg-white/10"}`}>
                    <Icon name="paperclip" className="h-4 w-4" /> {m.attachment.name}
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {t.status !== "closed" ? (
        <form onSubmit={reply} className="card p-4">
          <textarea className="input h-28 resize-y py-3" aria-label="متن پاسخ" placeholder="پاسخ خود را بنویسید…" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} required />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="btn-ghost cursor-pointer text-ink-500">
              <Icon name="paperclip" className="h-4 w-4" /> {file ? <span className="max-w-40 truncate">{file.name}</span> : "پیوست"}
              <input type="file" className="hidden" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </label>
            <button type="button" onClick={close} className="btn-ghost text-ink-500">بستن تیکت</button>
            <button className="btn-primary mr-auto" disabled={busy || !body.trim()}>{busy ? <Spinner /> : <><Icon name="send" className="h-4 w-4" /> ارسال</>}</button>
          </div>
        </form>
      ) : (
        <div className="card p-5 text-center">
          <p className="text-sm text-ink-500">این تیکت بسته شده است.</p>
          {t.rating ? (
            <p className="mt-2 text-sm">امتیاز شما: <Stars value={t.rating} className="align-middle" /></p>
          ) : (
            <div className="mt-3">
              <p className="mb-2 text-sm font-semibold">کیفیت پاسخ‌گویی را چطور ارزیابی می‌کنید؟</p>
              <div className="flex justify-center gap-1" dir="ltr">
                {[1, 2, 3, 4, 5].map((n) => <button key={n} onClick={() => rate(n)} className="text-3xl text-ink-200 transition hover:scale-110 hover:text-sun-500" aria-label={`${n} ستاره`}><Icon name="star" filled className="h-8 w-8" /></button>)}
              </div>
            </div>
          )}
          <Link href="/account/tickets/new" className="btn-outline mt-4">تیکت جدید</Link>
        </div>
      )}
    </div>
  );
}
