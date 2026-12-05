"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { PhoneChange } from "@/components/PhoneChange";
import { useSession, useToast } from "@/components/providers";
import { ThemeSegmented } from "@/components/ThemeToggle";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, timeAgo } from "@/lib/format";
import { deviceLabel, isMobileUA } from "@/lib/device";
import type { User } from "@/lib/types";
import { useApi } from "@/lib/useApi";

type Activity = { action: string; ip: string | null; user_agent: string | null; created_at: string };
const PLATFORM_FA: Record<string, string> = { web: "وب‌سایت", telegram: "ربات تلگرام", bale: "ربات بله", bot: "ربات" };
function activityInfo(action: string): { label: string; icon: string; tone: string } {
  const [kind, sub] = action.split(":");
  if (kind === "login") return { label: `ورود به حساب${sub ? ` از ${PLATFORM_FA[sub] || sub}` : ""}`, icon: "key", tone: "bg-brand-50 text-brand-700" };
  if (kind === "logout") return { label: "خروج از حساب", icon: "logout", tone: "bg-ink-100 text-ink-600" };
  if (kind === "session_revoked") return { label: "خروج از راه دور یک دستگاه", icon: "x", tone: "bg-sun-100 text-sun-600" };
  if (kind === "mfa_enabled") return { label: "فعال‌سازی تأیید دومرحله‌ای", icon: "shield", tone: "bg-mint-100 text-mint-600" };
  if (kind === "phone_changed") return { label: "تغییر شمارهٔ موبایل", icon: "edit", tone: "bg-sun-100 text-sun-600" };
  if (kind === "account_linked") return { label: `اتصال حساب به ${PLATFORM_FA[sub] || "پیام‌رسان"}`, icon: "link", tone: "bg-brand-50 text-brand-700" };
  return { label: action, icon: "info", tone: "bg-ink-100 text-ink-600" };
}

type Sess = { id: number; kind: string; platform: string | null; ip: string | null; user_agent: string | null; created_at: string; last_seen_at: string | null; current: boolean };

export default function SecurityPage() {
  const { user, setUser } = useSession();
  const toast = useToast();
  const sessions = useApi<Sess[]>("/auth/sessions");
  const activities = useApi<Activity[]>("/users/me/activities");
  const [showAll, setShowAll] = useState(false);
  const [name, setName] = useState(user?.full_name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [saving, setSaving] = useState(false);
  const [link, setLink] = useState<{ code: string; expires_in: number } | null>(null);
  const [left, setLeft] = useState(0);
  useEffect(() => { if (left > 0) { const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t); } }, [left]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const u = await api<User>("/users/me", { method: "PATCH", body: { full_name: name.trim() || null, email: email.trim() || null } });
      setUser(u);
      toast("success", "اطلاعات ذخیره شد.");
    } catch (err) { toast("error", (err as Error).message); } finally { setSaving(false); }
  };
  const makeLink = async () => {
    try { const r = await api<{ code: string; expires_in: number }>("/users/me/link-code", { method: "POST" }); setLink(r); setLeft(r.expires_in); }
    catch (e) { toast("error", (e as Error).message); }
  };
  const revoke = async (id: number) => {
    try { await api(`/auth/sessions/${id}`, { method: "DELETE" }); sessions.reload(); activities.reload(); toast("success", "نشست خارج شد."); }
    catch (e) { toast("error", (e as Error).message); }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black">امنیت و اتصال‌ها</h1>
      <form onSubmit={save} className="card grid gap-4 p-5 md:grid-cols-2">
        <h2 className="font-bold md:col-span-2">اطلاعات حساب</h2>
        <PhoneChange />
        <div><label className="label" htmlFor="nm">نام و نام خانوادگی</label><input id="nm" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></div>
        <div><label className="label" htmlFor="em">ایمیل (برای دریافت اعلان‌ها)</label><input id="em" type="email" className="input ltr" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} /></div>
        <div className="md:col-span-2 text-sm"><Link href="/account/verify-email" className="font-semibold text-brand-600">{user?.email_verified ? "ایمیل شما تأیید شده است؛ مدیریت ایمیل" : "تأیید ایمیل و ارسال مجدد لینک"}</Link><p className="mt-2 text-ink-500">تغییر ایمیل، تأیید قبلی و لینک‌های قدیمی را باطل می‌کند.</p></div>
        <div className="md:col-span-2"><button className="btn-primary" disabled={saving}>{saving ? <Spinner /> : "ذخیره"}</button></div>
      </form>

      <section className="card flex flex-wrap items-center justify-between gap-4 p-5" aria-labelledby="theme-h">
        <div>
          <h2 id="theme-h" className="font-bold">حالت نمایش</h2>
          <p className="mt-1 text-sm text-ink-500">انتخاب شما روی همین مرورگر ذخیره می‌شود؛ «مطابق دستگاه» از تنظیم سیستم‌عامل پیروی می‌کند.</p>
        </div>
        <ThemeSegmented />
      </section>

      <div className="card p-5">
        <h2 className="font-bold">اتصال به ربات تلگرام و بله</h2>
        <p className="mt-2 text-sm leading-7 text-ink-500">با اتصال حساب، سفارش‌ها، کیف پول و تیکت‌ها در ربات‌ها هم در دسترس خواهند بود و اعلان‌ها را در پیام‌رسان دریافت می‌کنید.</p>
        {user?.identities.length ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {user.identities.map((i) => (
              <span key={i.platform} className="chip bg-brand-50 py-1.5 text-brand-700"><Icon name={i.platform === "telegram" ? "telegram" : "bale"} className="h-4 w-4" />
                {i.platform === "telegram" ? "تلگرام" : "بله"} {i.username && <span className="ltr">@{i.username}</span>}</span>
            ))}
          </div>
        ) : null}
        <div className="mt-4">
          {link && left > 0 ? (
            <div className="on-dark rounded-2xl bg-night-900 p-5 text-white">
              <div className="text-sm text-ink-300">در ربات این دستور را ارسال کنید:</div>
              <div className="ltr mt-2 text-center text-2xl font-black tracking-widest">/link {link.code}</div>
              <div className="mt-2 text-center text-xs text-ink-300">اعتبار: {faDigits(Math.floor(left / 60))}:{faDigits(String(left % 60).padStart(2, "0"))}</div>
            </div>
          ) : (
            <button onClick={makeLink} className="btn-outline"><Icon name="link" className="h-4 w-4" /> دریافت کد اتصال</button>
          )}
        </div>
      </div>

      <div className="card overflow-hidden">
        <h2 className="border-b border-ink-100 px-5 py-4 font-bold">نشست‌های فعال</h2>
        <ul className="divide-y divide-ink-100">
          {(sessions.data || []).map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-ink-50">
                <Icon name={s.kind === "bot" ? "chat" : isMobileUA(s.user_agent) ? "bolt" : "home"} className="h-5 w-5 text-ink-500" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{s.kind === "bot" ? `ربات ${s.platform === "telegram" ? "تلگرام" : "بله"}` : deviceLabel(s.user_agent)} {s.current && <span className="chip mr-1 bg-brand-50 text-brand-700">همین دستگاه</span>}</div>
                <div className="truncate text-xs text-ink-400">
                  {s.ip && <><span className="ltr">{s.ip}</span> · </>}ورود {faDateTime(s.created_at)} · آخرین فعالیت {timeAgo(s.last_seen_at || s.created_at)}
                </div>
              </div>
              {!s.current && <button onClick={() => revoke(s.id)} className="btn-danger h-9 px-3 text-xs">خروج</button>}
            </li>
          ))}
        </ul>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h2 className="font-bold">فعالیت‌های اخیر حساب</h2>
          <span className="text-xs text-ink-400">ورودها و تغییرات امنیتی</span>
        </div>
        {activities.error ? (
          <p className="px-5 py-6 text-sm text-danger-600">{activities.error} <button className="font-bold underline" onClick={activities.reload}>تلاش دوباره</button></p>
        ) : activities.loading && !activities.data ? (
          <div className="grid place-items-center py-8 text-brand-600"><Spinner className="h-6 w-6" /></div>
        ) : !activities.data?.length ? (
          <p className="px-5 py-6 text-center text-sm text-ink-400">فعالیتی ثبت نشده است.</p>
        ) : (
          <>
            <ul className="divide-y divide-ink-100">
              {(showAll ? activities.data : activities.data.slice(0, 8)).map((a, i) => {
                const info = activityInfo(a.action);
                return (
                  <li key={i} className="flex items-center gap-3 px-5 py-3 text-sm">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${info.tone}`}><Icon name={info.icon} className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{info.label}</div>
                      <div className="truncate text-xs text-ink-400">
                        {a.user_agent && <>{deviceLabel(a.user_agent)} · </>}{a.ip && <><span className="ltr">{a.ip}</span> · </>}{faDateTime(a.created_at)}
                      </div>
                    </div>
                    <span className="hidden text-xs text-ink-400 sm:inline">{timeAgo(a.created_at)}</span>
                  </li>
                );
              })}
            </ul>
            {activities.data.length > 8 && (
              <button className="w-full border-t border-ink-100 py-3 text-xs font-bold text-brand-700 hover:bg-ink-50" onClick={() => setShowAll(!showAll)}>
                {showAll ? "نمایش کمتر" : `نمایش همه (${faDigits(activities.data.length)})`}
              </button>
            )}
            <p className="border-t border-ink-100 px-5 py-3 text-[11px] leading-6 text-ink-400">اگر فعالیتی را نمی‌شناسید، از بخش «نشست‌های فعال» آن دستگاه را خارج کنید و با پشتیبانی تماس بگیرید.</p>
          </>
        )}
      </div>
    </div>
  );
}
