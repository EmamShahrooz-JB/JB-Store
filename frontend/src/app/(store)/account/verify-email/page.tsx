"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useSession } from "@/components/providers";
import { Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { faDigits } from "@/lib/format";

type Status = { email: string | null; verified: boolean; sending_enabled: boolean; status: string; retry_after: number };
const STATES: Record<string, string> = {
  uncertain: "نتیجهٔ ارسال مشخص نیست؛ صندوق ایمیل را بررسی کنید. ارسال خودکار تکرار نمی‌شود.",
  locked: "تعداد تلاش برای کد بیش از حد مجاز است؛ کد جدید درخواست کنید.",
  queued: "در صف ارسال؛ هنوز تحویل به سرویس ایمیل تأیید نشده است.",
  sent: "سرویس ایمیل، پیام را پذیرفته است. صندوق ورودی و پوشهٔ هرزنامه را بررسی کنید.",
  failed: "ارسال ایمیل انجام نشد. پس از پایان محدودیت زمانی دوباره تلاش کنید.",
  expired: "اعتبار لینک قبلی تمام شده است؛ لینک جدید درخواست کنید.",
  cancelled: "لینک قبلی باطل شده است؛ برای نشانی فعلی لینک جدید بگیرید.",
  not_requested: "هنوز لینک تأیید درخواست نشده است.",
};

export default function VerifyEmailAccount() {
  const { user, refresh } = useSession();
  const [code, setCode] = useState("");
  const [email, setEmail] = useState(user?.email || "");
  const [data, setData] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  async function load() {
    const result = await api<Status>("/auth/email/status");
    setData(result); setLeft(result.retry_after);
  }
  useEffect(() => { load().catch(e => setError((e as Error).message)); }, []);
  useEffect(() => {
    if (data?.status !== "queued") return;
    const timer = setTimeout(() => load().catch(() => {}), 5000);
    return () => clearTimeout(timer);
  }, [data]);
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft(v => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  async function send(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const result = await api<{ status: string; retry_after: number }>("/auth/email/request", { body: { email: email.trim() } });
      setLeft(result.retry_after);
      setNotice(result.status === "verified" ? "این ایمیل قبلاً تأیید شده است." : "درخواست در صف ثبت شد. ارسال ممکن است چند لحظه طول بکشد.");
      await load(); await refresh();
    } catch (e) {
      const err = e as ApiError;
      setError(err.message);
      const details = err.details as { retry_after?: number } | undefined;
      if (details?.retry_after) setLeft(details.retry_after);
    } finally { setBusy(false); }
  }
  async function confirmCode(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await api("/auth/email/confirm-code", { body: { code } });
      setNotice("ایمیل شما تأیید شد."); setCode(""); await load(); await refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const unchanged = email.trim().toLowerCase() === data?.email;
  return <div className="mx-auto max-w-2xl space-y-6">
    <section className="card p-6 md:p-8">
      <span className="clay-icon mb-5 h-14 w-14 rounded-2xl bg-brand-100 text-brand-700"><Icon name={data?.verified ? "check" : "shield"} className="h-7 w-7" /></span>
      <h1 className="text-2xl font-black">تأیید آدرس ایمیل</h1>
      <p className="mt-3 text-sm leading-8 text-ink-500">برای اطمینان از اینکه اعلان‌ها فقط به صاحب ایمیل می‌رسند، نشانی خود را با کد شش‌رقمی یا لینک یک‌بارمصرف تأیید کنید. این کار جایگزین کد ورود موبایل نیست.</p>
      {data?.verified && <p role="status" className="mt-5 rounded-2xl bg-brand-50 p-4 text-sm text-brand-700">ایمیل شما تأیید شده است: <b dir="ltr" className="break-all">{data.email}</b></p>}
      {data && !data.sending_enabled && <p role="status" className="mt-5 rounded-2xl bg-sun-100 p-4 text-sm leading-7 text-ink-800">ارسال ایمیل هنوز فعال نشده است. مدیر سایت باید تنظیمات ارسال ایمیل را تکمیل کند. ورود و سایر امکانات حساب شما برقرار است.</p>}
      {data && !data.verified && <p role="status" className="mt-5 text-sm leading-7 text-ink-500">{STATES[data.status] || "برای ادامه، ایمیل تأیید جدید درخواست کنید."}</p>}
      <form onSubmit={send} className="mt-6 space-y-4">
        <div><label htmlFor="verification-email" className="label">آدرس ایمیل</label><input id="verification-email" type="email" autoComplete="email" className="input ltr" required value={email} maxLength={255} onChange={e => setEmail(e.target.value)} /></div>
        <p className="text-xs leading-6 text-ink-500">هر لینک ۳۰ دقیقه اعتبار دارد. ارسال مجدد، لینک قبلی را باطل می‌کند. تغییر ایمیل نیز تأیید قبلی را از بین می‌برد.</p>
        {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-600">{error}</p>}
        {notice && <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm text-brand-700">{notice}</p>}
        <button className="btn-primary w-full" disabled={busy || !data?.sending_enabled || left > 0 || (data?.verified && unchanged) || !email.trim()}>
          {busy ? <Spinner /> : left > 0 ? `ارسال مجدد تا ${faDigits(left)} ثانیه دیگر` : unchanged ? "ارسال مجدد لینک تأیید" : "ثبت ایمیل و درخواست لینک تأیید"}
        </button>
      </form>
      {!data?.verified && <form onSubmit={confirmCode} className="mt-6 space-y-3">
        <label htmlFor="email-otp" className="label">کد شش‌رقمی ایمیل</label>
        <input id="email-otp" className="input ltr" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} minLength={6} required value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ""))} />
        <button className="btn-primary w-full" disabled={busy || code.length !== 6}>تأیید کد ایمیل</button>
      </form>}
      <button type="button" onClick={() => { setError(""); load().then(() => refresh()).catch(e => setError(e.message)); }} className="btn-outline mt-4 w-full">بررسی دوبارهٔ وضعیت</button>
    </section>
    <Link href="/account" className="btn-outline">بازگشت به حساب کاربری</Link>
  </div>;
}
