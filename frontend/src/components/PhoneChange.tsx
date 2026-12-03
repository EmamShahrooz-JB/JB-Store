"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { faDigits, toLatinDigits } from "@/lib/format";
import type { User } from "@/lib/types";
import { Icon } from "./Icon";
import { useSession, useToast } from "./providers";
import { Spinner } from "./ui";

/** Two-step mobile number change: OTP goes to the NEW number; the server re-checks ownership and uniqueness. */
export function PhoneChange() {
  const { user, setUser } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<{ phone: string; ttl: number } | null>(null);
  const [code, setCode] = useState("");
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (left > 0) { const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t); } }, [left]);

  const reset = () => { setOpen(false); setSent(null); setPhone(""); setCode(""); setLeft(0); };
  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const p = toLatinDigits(sent?.phone || phone).replace(/\D/g, "");
    if (!/^(0?9\d{9}|989\d{9})$/.test(p)) { toast("error", "شمارهٔ موبایل معتبر وارد کنید (مثل ۰۹۱۲۳۴۵۶۷۸۹)."); return; }
    setBusy(true);
    try {
      const r = await api<{ phone: string; ttl: number; sent_via: string }>("/users/me/phone/request", { body: { phone: p } });
      setSent({ phone: r.phone, ttl: r.ttl }); setLeft(Math.min(r.ttl, 120)); setCode("");
      toast("success", `کد تأیید به ${faDigits(r.phone)} ارسال شد.`);
    } catch (err) { toast("error", (err as Error).message); } finally { setBusy(false); }
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sent) return;
    setBusy(true);
    try {
      const u = await api<User>("/users/me/phone/verify", { body: { phone: sent.phone, code: toLatinDigits(code).trim() } });
      setUser(u); reset();
      toast("success", "شمارهٔ موبایل با موفقیت تغییر کرد. از این پس با شمارهٔ جدید وارد شوید.");
    } catch (err) { toast("error", (err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="md:col-span-2">
      <label className="label" htmlFor="cur-phone">شماره موبایل</label>
      <div className="flex flex-wrap items-center gap-2">
        <input id="cur-phone" className="input ltr max-w-60 flex-1 bg-ink-50" value={faDigits(user?.phone || "")} disabled />
        {!open && <button type="button" className="btn-outline h-11 text-sm" onClick={() => setOpen(true)}><Icon name="edit" className="h-4 w-4" /> تغییر شماره</button>}
      </div>
      {open && (
        <div className="mt-3 rounded-2xl border border-ink-100 bg-ink-50/60 p-4">
          {!sent ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <label className="label" htmlFor="new-phone">شمارهٔ جدید</label>
                <input id="new-phone" className="input ltr" inputMode="tel" autoComplete="tel" placeholder="09xxxxxxxxx" maxLength={14} value={phone}
                  onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); send(); } }} />
              </div>
              <button type="button" className="btn-primary h-11" disabled={busy} onClick={() => send()}>{busy ? <Spinner /> : "ارسال کد"}</button>
              <button type="button" className="btn-ghost h-11" onClick={reset}>انصراف</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <label className="label" htmlFor="pc-code">کد ارسال‌شده به <span className="ltr">{faDigits(sent.phone)}</span></label>
                <input id="pc-code" className="input ltr tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code}
                  onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") verify(e); }} />
              </div>
              <button type="button" className="btn-primary h-11" disabled={busy || code.length < 4} onClick={verify}>{busy ? <Spinner /> : "تأیید و تغییر"}</button>
              <button type="button" className="btn-ghost h-11 text-xs" disabled={busy || left > 0} onClick={() => send()}>
                {left > 0 ? `ارسال دوباره (${faDigits(left)})` : "ارسال دوباره"}
              </button>
              <button type="button" className="btn-ghost h-11 text-xs" onClick={() => { setSent(null); setCode(""); }}>ویرایش شماره</button>
            </div>
          )}
          <p className="mt-3 text-xs leading-6 text-ink-500">
            پس از تغییر، ورود فقط با شمارهٔ جدید ممکن است و اتصال ربات‌های تلگرام/بله باید دوباره شماره را تأیید کنند. سفارش‌ها، کیف پول و سوابق شما بدون تغییر می‌مانند.
          </p>
        </div>
      )}
    </div>
  );
}
