"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useRef, useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ErrorLine, Loading, PageHeader, Panel, Select, Toggle, useAction, useAdminData } from "@/components/admin/kit";
import { PRIORITY, TICKET_CATEGORY_FA, TICKET_STATUS, TICKET_STATUS_FA } from "@/components/admin/labels";
import { Stars } from "@/components/Stars";
import { Icon } from "@/components/Icon";
import { Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits } from "@/lib/format";

type Msg = { id: number; sender_type: string; body: string; is_internal: boolean; attachment: { name: string; mime: string; size: number; id: number } | null; created_at: string };
type Detail = { number: string; subject: string; category: string; priority: string; status: string; channel: string; rating: number | null; rating_comment: string | null;
  created_at: string; user: { id: number; phone: string | null; full_name: string | null }; ai_category: string | null; ai_summary: string | null; messages: Msg[] };

export default function TicketDetailPage() {
  return <RequirePerm perm={["tickets.manage"]}><TicketDetail /></RequirePerm>;
}

function TicketDetail() {
  const { number } = useParams<{ number: string }>();
  const { href, can } = useAdmin();
  const { data: t, error, loading, reload } = useAdminData<Detail>(`/admin/tickets/${encodeURIComponent(number)}`);
  const { run, busy } = useAction();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [summary, setSummary] = useState<string | null>(null);

  if (loading && !t) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  if (!t) return null;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.set("body", body.trim());
    fd.set("internal", internal ? "true" : "false");
    if (file) fd.set("attachment", file);
    if (await run(() => api(`/admin/tickets/${t.number}/reply`, { form: fd }), internal ? "یادداشت داخلی ثبت شد." : "پاسخ ارسال شد و به کاربر اطلاع داده می‌شود.")) {
      setBody(""); setFile(null); setInternal(false);
      if (fileRef.current) fileRef.current.value = "";
      reload();
    }
  };
  const setStatus = async (status: string, priority?: string) => {
    if (await run(() => api(`/admin/tickets/${t.number}/status`, { body: { status, priority: priority || null } }), "به‌روزرسانی شد.")) reload();
  };

  return (
    <>
      <PageHeader back={href("/tickets")} title={t.subject}
        subtitle={<span className="flex flex-wrap items-center gap-2"><span className="ltr">#{t.number}</span><StatusBadge status={t.status} label={TICKET_STATUS_FA[t.status]} />
          <span>{TICKET_CATEGORY_FA[t.category] || t.category}</span>·<span>{faDateTime(t.created_at)}</span></span>} />

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <div className="space-y-3">
            {t.messages.map((m) => {
              const staff = m.sender_type !== "user";
              return (
                <div key={m.id} className={`flex ${staff ? "justify-start" : "justify-end"}`}>
                  <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-7 ${m.is_internal ? "border-2 border-dashed border-sun-500 bg-sun-100/50" : staff ? "on-dark bg-night-900 text-white" : "card"}`}>
                    <div className={`mb-1 text-xs ${staff && !m.is_internal ? "text-ink-300" : "text-ink-400"}`}>
                      {m.is_internal ? "یادداشت داخلی (کاربر نمی‌بیند)" : staff ? "پشتیبانی" : "کاربر"} · {faDateTime(m.created_at)}
                    </div>
                    <p className="whitespace-pre-wrap">{m.body}</p>
                    {m.attachment && (
                      <a href={`/api/v1/admin/tickets/${t.number}/attachments/${m.attachment.id}`} className={`mt-2 inline-flex items-center gap-1 text-xs font-bold underline ${staff && !m.is_internal ? "text-brand-100" : "text-brand-700"}`}>
                        <Icon name="paperclip" className="h-4 w-4" />{m.attachment.name} ({faDigits(Math.ceil(m.attachment.size / 1024))}KB)
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <form onSubmit={send} className="card p-4">
            <textarea className={`input h-32 py-2 ${internal ? "border-sun-500 bg-sun-100/30" : ""}`} placeholder={internal ? "یادداشت داخلی برای همکاران…" : "پاسخ به کاربر…"}
              value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} aria-label="متن پاسخ" />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Toggle checked={internal} onChange={setInternal} label="یادداشت داخلی" />
              <label className="btn-ghost h-9 cursor-pointer text-xs"><Icon name="paperclip" className="h-4 w-4" />{file ? file.name : "پیوست"}
                <input ref={fileRef} type="file" className="hidden" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
              <div className="flex-1" />
              <button className="btn-primary h-10" disabled={busy || !body.trim()}>{busy ? <Spinner /> : <><Icon name="send" className="h-4 w-4" />{internal ? "ثبت یادداشت" : "ارسال پاسخ"}</>}</button>
            </div>
          </form>
        </div>

        <div className="space-y-5">
          <Panel title="کاربر">
            <div className="font-bold">{t.user.full_name || "بدون نام"}</div>
            <div className="ltr text-right text-sm text-ink-500">{faDigits(t.user.phone || "")}</div>
            {can("users.view") && <Link href={href(`/users/${t.user.id}`)} className="btn-outline mt-3 h-9 w-full text-xs">پروفایل و سفارش‌ها</Link>}
          </Panel>
          <Panel title="وضعیت و اولویت">
            <div className="space-y-3">
              <Select label="وضعیت" value={t.status} onChange={(s) => setStatus(s)} options={TICKET_STATUS} />
              <Select label="اولویت" value={t.priority} onChange={(p) => setStatus(t.status, p)} options={PRIORITY} />
              {t.rating && <div className="rounded-xl bg-sun-100/60 p-3 text-sm">امتیاز کاربر: <Stars value={t.rating} className="align-middle" />{t.rating_comment && <p className="mt-1 text-ink-600">{t.rating_comment}</p>}</div>}
            </div>
          </Panel>
          {can("ai.use") && (
            <Panel title="دستیار هوش مصنوعی" actions={<button className="text-xs font-bold text-brand-700" disabled={busy}
              onClick={async () => { const r = await run(() => api<{ summary: string }>(`/admin/tickets/${t.number}/ai-summary`, { method: "POST" })); if (r) setSummary(r.summary); }}>
              <Icon name="sparkle" className="inline h-4 w-4" /> خلاصه‌سازی</button>}>
              <p className="whitespace-pre-wrap text-sm leading-7 text-ink-600">{summary || t.ai_summary || "برای خلاصه مکالمه روی «خلاصه‌سازی» بزنید. هوش مصنوعی فقط پیشنهاد می‌دهد و هیچ اقدامی انجام نمی‌دهد."}</p>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
