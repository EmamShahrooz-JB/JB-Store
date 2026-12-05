"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";

export default function VerifyEmailLink() {
  const initialized = useRef(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const value = new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
    // Remove proof from history immediately; never keep it in localStorage, cookies or analytics.
    window.history.replaceState(null, "", window.location.pathname);
    if (/^[A-Za-z0-9_-]{43}$/.test(value)) setToken(value);
    else setError("لینک تأیید ناقص یا نامعتبر است. یک لینک جدید درخواست کنید.");
  }, []);
  async function confirm() {
    setBusy(true); setError("");
    try {
      await api("/auth/email/confirm", { body: { token } });
      setDone(true); setToken("");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto flex min-h-[65vh] max-w-xl items-center px-4 py-12">
    <section className="card w-full p-7 text-center md:p-10">
      <span className="clay-icon mx-auto mb-6 h-16 w-16 rounded-2xl bg-brand-100 text-brand-700"><Icon name={done ? "check" : "shield"} className="h-8 w-8" /></span>
      <h1 className="text-2xl font-black">{done ? "ایمیل شما تأیید شد" : "تأیید آدرس ایمیل"}</h1>
      <p className="mt-4 text-sm leading-8 text-ink-500">{done ? "مالکیت این آدرس ایمیل با موفقیت ثبت شد. می‌توانید به حساب کاربری خود برگردید." : "اگر تأیید ایمیل حساب جی‌بی استور را درخواست کرده‌اید، دکمهٔ زیر را بزنید. این لینک برای ورود به حساب نیست و اطلاعات ورود از شما نمی‌خواهد."}</p>
      {error && <p role="alert" className="mt-5 rounded-xl bg-danger-50 p-4 text-sm leading-7 text-danger-600">{error}</p>}
      {done && <p role="status" className="sr-only">ایمیل با موفقیت تأیید شد.</p>}
      {!done && token && <button type="button" onClick={confirm} className="btn-primary mt-6 w-full" disabled={busy}>{busy ? <Spinner /> : "تأیید ایمیل من"}</button>}
      <Link href={done ? "/account" : "/account/verify-email"} className="btn-outline mt-4 w-full">{done ? "رفتن به حساب کاربری" : "درخواست لینک جدید / ارسال مجدد"}</Link>
    </section>
  </main>;
}
