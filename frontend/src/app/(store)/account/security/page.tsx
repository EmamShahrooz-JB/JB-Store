"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useSession, useToast } from "@/components/providers";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDigits, timeAgo } from "@/lib/format";
import type { User } from "@/lib/types";
import { useApi } from "@/lib/useApi";

type Sess = { id: number; kind: string; platform: string | null; ip: string | null; user_agent: string | null; created_at: string; last_seen_at: string | null; current: boolean };

export default function SecurityPage() {
  const { user, setUser } = useSession();
  const toast = useToast();
  const sessions = useApi<Sess[]>("/auth/sessions");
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
    try { await api(`/auth/sessions/${id}`, { method: "DELETE" }); sessions.reload(); toast("success", "نشست خارج شد."); }
    catch (e) { toast("error", (e as Error).message); }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black">امنیت و اتصال‌ها</h1>
      <form onSubmit={save} className="card grid gap-4 p-5 md:grid-cols-2">
        <h2 className="font-bold md:col-span-2">اطلاعات حساب</h2>
        <div><label className="label">شماره موبایل</label><input className="input ltr bg-ink-50" value={faDigits(user?.phone || "")} disabled /></div>
        <div><label className="label" htmlFor="nm">نام و نام خانوادگی</label><input id="nm" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></div>
        <div className="md:col-span-2"><label className="label" htmlFor="em">ایمیل (برای دریافت اعلان‌ها)</label><input id="em" type="email" className="input ltr" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} /></div>
        <div className="md:col-span-2"><button className="btn-primary" disabled={saving}>{saving ? <Spinner /> : "ذخیره"}</button></div>
      </form>

      <div className="card p-5">
        <h2 className="font-bold">اتصال به ربات تلگرام و بله</h2>
        <p className="mt-2 text-sm leading-7 text-ink-500">با اتصال حساب، سفارش‌ها، کیف پول و تیکت‌ها در ربات‌ها هم در دسترس خواهند بود و اعلان‌ها را در پیام‌رسان دریافت می‌کنید.</p>
        {user?.identities.length ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {user.identities.map((i) => (
              <span key={i.platform} className="chip bg-brand-50 py-1.5 text-brand-700"><Icon name={i.platform === "telegram" ? "telegram" : "chat"} className="h-4 w-4" />
                {i.platform === "telegram" ? "تلگرام" : "بله"} {i.username && <span className="ltr">@{i.username}</span>}</span>
            ))}
          </div>
        ) : null}
        <div className="mt-4">
          {link && left > 0 ? (
            <div className="rounded-2xl bg-ink-900 p-5 text-white">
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
              <Icon name={s.kind === "bot" ? "chat" : "lock"} className="h-5 w-5 text-ink-400" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{s.kind === "bot" ? `ربات ${s.platform === "telegram" ? "تلگرام" : "بله"}` : "مرورگر"} {s.current && <span className="chip mr-1 bg-brand-50 text-brand-700">همین دستگاه</span>}</div>
                <div className="truncate text-xs text-ink-400"><span className="ltr">{s.user_agent?.slice(0, 70) || ""}</span> · آخرین فعالیت {timeAgo(s.last_seen_at || s.created_at)}</div>
              </div>
              {!s.current && <button onClick={() => revoke(s.id)} className="btn-danger h-9 px-3 text-xs">خروج</button>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
