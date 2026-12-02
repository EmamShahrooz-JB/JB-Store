"use client";
import { useState } from "react";
import { useAdmin } from "@/components/admin/AdminRoot";
import { ConfirmAction, ErrorLine, Loading, PageHeader, Panel, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, timeAgo } from "@/lib/format";

type Sess = { id: number; kind: string; platform: string | null; ip: string | null; user_agent: string | null; created_at: string; last_seen_at: string | null; current: boolean };

function device(ua: string | null): string {
  if (!ua) return "نامشخص";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return [br, os].filter(Boolean).join(" روی ") || ua.slice(0, 40);
}
const KIND_FA: Record<string, string> = { web: "وب", bot: "ربات", telegram: "تلگرام", bale: "بله" };

/** Every staff member can manage their own security, so no extra permission is required. */
export default function SecurityPage() {
  const { me } = useAdmin();
  const { data, error, loading, reload } = useAdminData<Sess[]>("/auth/sessions");
  const { run, busy } = useAction();
  const [revokeAll, setRevokeAll] = useState(false);
  if (!me) return <Loading />;
  const others = (data || []).filter((s) => !s.current);
  return (
    <>
      <PageHeader title="امنیت حساب من" subtitle={<span className="ltr">{faDigits(me.phone)}</span>} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="ورود دومرحله‌ای (TOTP)">
          <div className={`flex items-center gap-3 rounded-xl p-4 ${me.totp_enabled ? "bg-brand-50" : "bg-sun-100/70"}`}>
            <Icon name={me.totp_enabled ? "shield" : "alert"} className={`h-8 w-8 ${me.totp_enabled ? "text-brand-700" : "text-sun-600"}`} />
            <div>
              <div className="font-extrabold">{me.totp_enabled ? "فعال است" : "فعال نیست"}</div>
              <div className="text-xs text-ink-500">{me.mfa_passed ? "این نشست با کد دومرحله‌ای تأیید شده است." : "این نشست هنوز تأیید دومرحله‌ای نشده است."}</div>
            </div>
          </div>
          <ul className="mt-4 space-y-2 text-xs leading-6 text-ink-600">
            <li>• برای هر ورود به پنل، علاوه بر کد پیامکی، کد ۶ رقمی اپلیکیشن احراز هویت لازم است.</li>
            <li>• در صورت گم شدن گوشی، مالک می‌تواند از صفحه کاربر شما TOTP را بازنشانی کند؛ مالک اصلی از طریق اسکریپت سرور (<span className="ltr font-mono">create_owner --reset-mfa</span>).</li>
            <li>• کد پیامکی و کد ۶ رقمی اپلیکیشن را با هیچ‌کس به اشتراک نگذارید؛ هیچ‌کدام از همکاران فروشگاه آن را نمی‌پرسند.</li>
          </ul>
        </Panel>

        <Panel title={`نشست‌های فعال (${faDigits(data?.length || 0)})`} className="lg:col-span-2" pad={false}
          actions={others.length > 0 && <button className="btn-danger h-9 text-xs" onClick={() => setRevokeAll(true)}>خروج از همه دستگاه‌های دیگر</button>}>
          {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : (
            <ul className="divide-y divide-ink-100">
              {(data || []).map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <div className="grid h-10 w-10 place-items-center rounded-xl bg-ink-50"><Icon name={s.kind === "web" ? "home" : "chat"} className="h-5 w-5 text-ink-500" /></div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold">{device(s.user_agent)} {s.current && <span className="chip mr-1 bg-brand-50 text-brand-700">همین دستگاه</span>}</div>
                    <div className="text-xs text-ink-500">{KIND_FA[s.kind] || s.kind}{s.platform && ` · ${s.platform}`} · <span className="ltr">{s.ip || "—"}</span> · ورود {faDateTime(s.created_at)} · آخرین فعالیت {timeAgo(s.last_seen_at || s.created_at)}</div>
                  </div>
                  {!s.current && <button className="btn-ghost h-8 text-xs text-danger-600" disabled={busy}
                    onClick={async () => { if (await run(() => api(`/auth/sessions/${s.id}`, { method: "DELETE" }), "نشست بسته شد.")) reload(); }}>خروج</button>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <ConfirmAction open={revokeAll} onClose={() => setRevokeAll(false)} busy={busy} danger title="خروج از همه دستگاه‌های دیگر"
        text={`${faDigits(others.length)} نشست دیگر (شامل ربات‌های متصل) بسته می‌شود.`} confirmLabel="خروج از همه"
        onConfirm={async () => {
          await run(async () => { for (const s of others) await api(`/auth/sessions/${s.id}`, { method: "DELETE" }); }, "همه نشست‌های دیگر بسته شدند.");
          setRevokeAll(false);
          reload();
        }} />
      {busy && <div className="fixed bottom-4 left-4"><Spinner /></div>}
    </>
  );
}
