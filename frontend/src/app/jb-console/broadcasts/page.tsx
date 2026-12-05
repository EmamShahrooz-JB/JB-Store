"use client";
import { useEffect, useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { ConfirmAction, ErrorLine, Field, Loading, PageHeader, Pager, Panel, qs, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, toLatinDigits } from "@/lib/format";

type Broadcast = {
  id: number; title: string; body: string; link: string | null; audience: string; audience_label: string; audience_params: Record<string, unknown> | null;
  channels: string[]; status: "queued" | "running" | "done" | "failed" | "cancelled"; total: number; sent: number; last_error: string | null;
  created_at: string; started_at: string | null; finished_at: string | null;
};
const CHANNELS: [string, string, string][] = [["inapp", "اعلان سایت", "bell"], ["telegram", "ربات تلگرام", "telegram"], ["bale", "ربات بله", "bale"], ["sms", "پیامک", "send"]];
const STATUS: Record<Broadcast["status"], [string, string]> = {
  queued: ["در صف", "bg-sun-100 text-sun-700"], running: ["در حال ارسال", "bg-sky-50 text-sky-800"], done: ["ارسال شد", "bg-mint-100 text-mint-600"],
  failed: ["خطا", "bg-danger-50 text-danger-600"], cancelled: ["لغو شد", "bg-ink-100 text-ink-500"],
};

export default function BroadcastsPage() {
  return <RequirePerm perm={["notifications.send"]}><Broadcasts /></RequirePerm>;
}

function Broadcasts() {
  const [page, setPage] = useState(1);
  const { data, meta, error, loading, reload } = useAdminData<Broadcast[]>(`/admin/broadcasts${qs({ page })}`);
  const [cancel, setCancel] = useState<Broadcast | null>(null);
  const { run, busy } = useAction();
  const active = (data || []).some((b) => b.status === "queued" || b.status === "running");
  useEffect(() => { if (!active) return; const t = setInterval(reload, 4000); return () => clearInterval(t); }, [active, reload]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  const smsAvailable = !!meta?.sms_available;
  const audiences = (meta?.audiences || {}) as Record<string, string>;
  return (
    <>
      <PageHeader title="اعلان همگانی" subtitle="ارسال پیام به گروهی از مشتریان در پس‌زمینه (دسته‌های ۳۰۰تایی، قابل ادامه پس از قطعی). فقط به کاربران فعال ارسال می‌شود و برای پیام‌رسان‌ها فقط کاربران متصل دریافت می‌کنند." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Composer smsAvailable={smsAvailable} audiences={audiences} onSent={() => { setPage(1); reload(); }} />
        <Panel title="ارسال‌های اخیر" icon="history" pad={false}>
          {(data || []).length === 0 ? <p className="p-8 text-center text-sm text-ink-400">هنوز اعلانی ارسال نشده است.</p> : (
            <ul className="divide-y divide-ink-950/[0.06]">
              {(data || []).map((b) => {
                const pct = b.total ? Math.min(100, Math.round((b.sent / b.total) * 100)) : b.status === "done" ? 100 : 0;
                return (
                  <li key={b.id} className="p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="min-w-0 flex-1 truncate">{b.title}</b>
                      <span className={`chip ${STATUS[b.status][1]}`}>{STATUS[b.status][0]}</span>
                      {(b.status === "queued" || b.status === "running") && <button className="btn-ghost h-8 px-2 text-xs text-danger-600" onClick={() => setCancel(b)}>توقف</button>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-6 text-ink-500">{b.body}</p>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                      <div className={`h-full rounded-full transition-all ${b.status === "failed" ? "bg-danger-500" : "bg-gradient-to-l from-brand-400 to-brand-solid"}`} style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-400">
                      <span>{b.audience_label}</span>
                      <span>{faDigits(b.sent)} از {faDigits(b.total)} نفر</span>
                      <span>{b.channels.map((c) => CHANNELS.find((x) => x[0] === c)?.[1] || c).join("، ")}</span>
                      <span>{faDateTime(b.created_at)}</span>
                    </div>
                    {b.last_error && <p className="mt-1 text-xs text-danger-600">{b.last_error}</p>}
                  </li>
                );
              })}
            </ul>
          )}
          <Pager meta={meta} onPage={setPage} />
        </Panel>
      </div>
      <ConfirmAction open={!!cancel} onClose={() => setCancel(null)} busy={busy} danger title="توقف ارسال" confirmLabel="توقف"
        text="ارسال به بقیهٔ مخاطبان متوقف می‌شود. پیام‌هایی که تا الان ارسال شده‌اند قابل بازگشت نیستند."
        onConfirm={async () => { if (cancel && (await run(() => api(`/admin/broadcasts/${cancel.id}/cancel`, { method: "POST" }), "ارسال متوقف شد."))) { setCancel(null); reload(); } }} />
    </>
  );
}

function Composer({ smsAvailable, audiences, onSent }: { smsAvailable: boolean; audiences: Record<string, string>; onSent: () => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({ title: "", body: "", link: "", audience: "all", days: "30", phones: "", channels: ["inapp"] as string[] });
  const [count, setCount] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((x) => ({ ...x, [k]: v })); if (k === "audience" || k === "days" || k === "phones") setCount(null); };
  const payload = () => ({
    title: f.title.trim(), body: f.body.trim(), link: f.link.trim() || null, audience: f.audience, channels: f.channels,
    days: f.audience === "inactive" ? Number(toLatinDigits(f.days)) || 30 : null,
    phones: f.audience === "users" ? toLatinDigits(f.phones).split(/[\s,،]+/).map((x) => x.trim()).filter(Boolean) : [],
  });
  const preview = async () => { const r = await run(() => api<{ recipients: number }>("/admin/broadcasts/preview", { body: payload() })); if (r) setCount(r.recipients); };
  const send = async () => {
    const r = await run(() => api("/admin/broadcasts", { body: payload() }), "اعلان در صف ارسال قرار گرفت.");
    setConfirm(false);
    if (r) { setF({ title: "", body: "", link: "", audience: "all", days: "30", phones: "", channels: ["inapp"] }); setCount(null); onSent(); }
  };
  const ready = f.title.trim().length >= 3 && f.body.trim().length >= 5 && f.channels.length > 0 && (f.audience !== "users" || f.phones.trim());
  return (
    <Panel title="پیام جدید" icon="send">
      <div className="grid gap-3">
        <Field label="عنوان *"><input className="input" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={200} /></Field>
        <Field label="متن پیام *" hint={`${faDigits(f.body.length)} / ۲۰۰۰ — پیامک‌ها کوتاه‌تر بهتر است.`}><textarea className="input h-28 py-2 leading-7" value={f.body} onChange={(e) => set("body", e.target.value)} maxLength={2000} /></Field>
        <Field label="لینک (اختیاری)" hint={<>مسیر داخلی مثل <bdi dir="ltr">/campaigns/yalda</bdi> یا لینک https</>}><input className="input ltr text-left" value={f.link} onChange={(e) => set("link", e.target.value)} maxLength={300} /></Field>
        <Field label="مخاطبان">
          <div className="flex flex-wrap gap-2">
            {Object.entries(audiences).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={f.audience === k} onClick={() => set("audience", k)}
                className={`chip py-2 transition ${f.audience === k ? "bg-brand-solid text-white" : "bg-ink-50 text-ink-600 hover:bg-brand-50"}`}>{l}</button>
            ))}
          </div>
        </Field>
        {f.audience === "inactive" && <Field label="بدون ورود در چند روز اخیر"><input className="input ltr w-32" inputMode="numeric" value={f.days} onChange={(e) => set("days", e.target.value)} /></Field>}
        {f.audience === "users" && <Field label="شماره‌های موبایل" hint="هر شماره در یک خط یا با کاما"><textarea className="input ltr h-24 py-2 text-left" value={f.phones} onChange={(e) => set("phones", e.target.value)} /></Field>}
        <Field label="کانال‌ها">
          <div className="flex flex-wrap gap-2">
            {CHANNELS.map(([k, l, icon]) => {
              const disabled = k === "sms" && !smsAvailable;
              const on = f.channels.includes(k);
              return (
                <button key={k} type="button" disabled={disabled} aria-pressed={on} title={disabled ? "پنل پیامک تنظیم نشده یا رویداد «اعلان همگانی» در تنظیمات پیامک فعال نیست." : undefined}
                  onClick={() => set("channels", on ? f.channels.filter((x) => x !== k) : [...f.channels, k])}
                  className={`chip py-2 transition disabled:cursor-not-allowed disabled:opacity-40 ${on ? "bg-brand-solid text-white" : "bg-ink-50 text-ink-600 hover:bg-brand-50"}`}>
                  <Icon name={icon} className="h-4 w-4" /> {l}
                </button>
              );
            })}
          </div>
          {!smsAvailable && <p className="mt-1 text-[11px] text-ink-400">ارسال پیامک غیرفعال است (کلید پنل یا رویداد «broadcast» در تنظیمات پیامک).</p>}
        </Field>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="button" className="btn-outline" disabled={busy} onClick={preview}><Icon name="users" className="h-4 w-4" /> شمارش مخاطبان</button>
          {count !== null && <span className="chip bg-brand-50 text-brand-700">{faDigits(count)} نفر</span>}
          <button type="button" className="btn-primary mr-auto" disabled={busy || !ready} onClick={() => setConfirm(true)}>{busy ? <Spinner /> : <><Icon name="send" className="h-4 w-4" /> ارسال</>}</button>
        </div>
      </div>
      <ConfirmAction open={confirm} onClose={() => setConfirm(false)} busy={busy} title="ارسال اعلان همگانی" confirmLabel="بله، ارسال شود"
        text={`«${f.title}» برای ${audiences[f.audience] || f.audience}${count !== null ? ` (${faDigits(count)} نفر)` : ""} از طریق ${f.channels.map((c) => CHANNELS.find((x) => x[0] === c)?.[1]).join("، ")} ارسال می‌شود. این کار قابل بازگشت نیست.`}
        onConfirm={send} />
    </Panel>
  );
}
