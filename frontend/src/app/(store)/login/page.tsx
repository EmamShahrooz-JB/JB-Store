"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { BrandMark, Logo } from "@/components/Logo";
import { useSession } from "@/components/providers";
import { PageLoader, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { faDigits, toLatinDigits } from "@/lib/format";
import type { User } from "@/lib/types";

function safeNext(n: string | null) {
  // same-origin paths only: "/x" yes; protocol-relative ("//", "/" + backslash), absolute URLs and /login loops no.
  return n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") && !n.startsWith("/login") ? n : "/account";
}

function LoginInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const { user, setUser, refresh } = useSession();
  // `next` (in-app links) or `callbackUrl` (server-side guard in src/proxy.ts)
  const next = safeNext(sp.get("next") || sp.get("callbackUrl"));
  const [step, setStep] = useState<"phone" | "code" | "mfa">("phone");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [ref, setRef] = useState(sp.get("ref") || "");
  useEffect(() => {
    if (ref) return;
    try {
      const saved = JSON.parse(localStorage.getItem("jb_ref") || "null");
      if (saved && saved.exp > Date.now()) setRef(saved.code);
    } catch { /* ignore */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const [sentVia, setSentVia] = useState("sms");
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user && step === "phone") router.replace(next);
  }, [user, step, next, router]);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ ttl: number; sent_via: string }>("/auth/otp/request", { body: { phone: toLatinDigits(phone) } });
      setSentVia(r.sent_via || "sms");
      setStep("code");
      setLeft(r.ttl || 120);
      setCode("");
      setTimeout(() => codeRef.current?.focus(), 50);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ user: User; mfa_required: boolean; created: boolean }>("/auth/otp/verify", {
        body: { phone: toLatinDigits(phone), code: toLatinDigits(code), referral_code: ref || null, email: email.trim() || null },
      });
      if (r.mfa_required) {
        setStep("mfa");
        setCode("");
        return;
      }
      setUser(r.user);
      await refresh();
      router.replace(r.created ? "/account/verify-email" : next);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const verifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api("/auth/mfa/verify", { body: { code: toLatinDigits(code) } });
      await refresh();
      router.replace(next);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto grid min-h-[75vh] max-w-5xl items-center gap-10 px-4 py-10 md:grid-cols-2">
      <div className="hidden md:block">
        <BrandMark size={132} priority className="animate-float mb-6 drop-shadow-[0_22px_30px_rgb(101_66_245/0.45)]" />
        <h1 className="text-4xl font-black leading-[1.5]">یک حساب،<br /><span className="text-gradient">همه کانال‌ها.</span></h1>
        <p className="mt-5 max-w-sm leading-8 text-ink-500">با همین شماره موبایل در وب‌سایت، ربات تلگرام و ربات بله خرید کنید؛ سفارش‌ها، کیف پول و تیکت‌ها همه‌جا یکسان‌اند.</p>
        <ul className="mt-8 space-y-3 text-sm text-ink-600">
          {["بدون رمز عبور؛ ورود با کد یک‌بارمصرف", "کیف پول و امتیاز باشگاه مشتریان", "پیگیری لحظه‌ای سفارش‌ها"].map((t) => (
            <li key={t} className="flex items-center gap-2"><span className="clay-icon h-7 w-7 rounded-full bg-brand-100 text-brand-700"><Icon name="check" className="h-3.5 w-3.5" /></span>{t}</li>
          ))}
        </ul>
      </div>
      <div className="card mx-auto w-full max-w-md p-7 md:p-9">
        <div className="mb-7 flex justify-center md:hidden"><Logo size={60} /></div>
        {step === "phone" && (
          <form onSubmit={send} noValidate>
            <h2 className="text-xl font-extrabold">{sp.get("mode") === "register" ? "ساخت حساب کاربری" : "ورود یا ثبت‌نام"}</h2>
            <p className="mt-2 text-sm leading-7 text-ink-500">{sp.get("mode") === "register"
              ? "شماره موبایل خود را وارد کنید؛ با تأیید کد یک‌بارمصرف، حساب شما بلافاصله ساخته می‌شود — بدون رمز عبور."
              : "شماره موبایل خود را وارد کنید."}</p>
            <label className="label mt-5" htmlFor="signup-email">ایمیل (اختیاری؛ برای تکمیل حساب جدید)</label>
            <input id="signup-email" type="email" autoComplete="email" className="input ltr" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={255} />
            <p className="mt-2 text-xs leading-6 text-ink-500">پس از ساخت حساب، لینک تأیید به این نشانی ارسال می‌شود؛ در صورت آماده‌نبودن سرویس ایمیل، بعداً از حساب خود اقدام کنید. ایمیل حساب‌های موجود در این مرحله تغییر نمی‌کند.</p>
            <label className="label mt-6" htmlFor="phone">شماره موبایل</label>
            <input id="phone" className="input h-12 text-center text-lg tracking-widest ltr" inputMode="numeric" autoComplete="tel" placeholder="09xxxxxxxxx"
              value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={14} autoFocus required />
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-ink-500">کد معرف دارید؟</summary>
              <input className="input mt-2 ltr" aria-label="کد معرف" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="کد معرف (اختیاری)" maxLength={20} />
            </details>
            {error && <p className="mt-4 rounded-xl bg-danger-50 p-3 text-sm text-danger-600">{error}</p>}
            <button className="btn-primary mt-6 h-12 w-full text-base" disabled={busy || toLatinDigits(phone).replace(/\D/g, "").length < 10}>
              {busy ? <Spinner /> : "دریافت کد تأیید"}
            </button>
            <p className="mt-5 text-center text-xs leading-6 text-ink-400">ورود شما به معنای پذیرش <a href="/terms" className="text-brand-600">قوانین و مقررات</a> است.</p>
          </form>
        )}
        {step === "code" && (
          <form onSubmit={verify}>
            <button type="button" onClick={() => { setStep("phone"); setError(null); }} className="mb-4 inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-800">
              <Icon name="chevron" className="h-4 w-4 rotate-180" /> ویرایش شماره
            </button>
            <h2 className="text-xl font-extrabold">کد تأیید</h2>
            <p className="mt-2 text-sm leading-7 text-ink-500">
              {sentVia === "telegram" || sentVia === "bale"
                ? <>کد ۶ رقمی ورود به حساب <span className="ltr font-bold text-ink-800">{faDigits(phone)}</span> در ربات {sentVia === "telegram" ? "تلگرام" : "بله"} برای شما ارسال شد.</>
                : sentVia === "dev_log"
                  ? <>محیط توسعه: کد ورود در لاگ سرور ثبت شد (پیامک فعال نیست).</>
                  : <>کد ۶ رقمی پیامک‌شده به <span className="ltr font-bold text-ink-800">{faDigits(phone)}</span> را وارد کنید.</>}
            </p>
            <input ref={codeRef} className="input mt-6 h-14 text-center text-2xl font-bold tracking-[0.6em] ltr" inputMode="numeric" autoComplete="one-time-code"
              maxLength={6} value={code} onChange={(e) => { const v = toLatinDigits(e.target.value).replace(/\D/g, ""); setCode(v); }} aria-label="کد تأیید" />
            {error && <p className="mt-4 rounded-xl bg-danger-50 p-3 text-sm text-danger-600">{error}</p>}
            <button className="btn-primary mt-6 h-12 w-full text-base" disabled={busy || code.length !== 6}>{busy ? <Spinner /> : "ورود"}</button>
            <div className="mt-5 text-center text-sm">
              {left > 0 ? <span className="text-ink-400">ارسال مجدد تا {faDigits(left)} ثانیه دیگر</span>
                : <button type="button" onClick={() => send()} className="font-semibold text-brand-600" disabled={busy}>ارسال مجدد کد</button>}
            </div>
          </form>
        )}
        {step === "mfa" && (
          <form onSubmit={verifyMfa}>
            <span className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-inverse text-on-inverse"><Icon name="lock" /></span>
            <h2 className="text-xl font-extrabold">تأیید دومرحله‌ای</h2>
            <p className="mt-2 text-sm text-ink-500">کد ۶ رقمی اپلیکیشن احراز هویت (Authenticator) را وارد کنید.</p>
            <input className="input mt-6 h-14 text-center text-2xl font-bold tracking-[0.6em] ltr" inputMode="numeric" maxLength={6} autoFocus
              value={code} onChange={(e) => setCode(toLatinDigits(e.target.value).replace(/\D/g, ""))} aria-label="کد احراز هویت" />
            {error && <p className="mt-4 rounded-xl bg-danger-50 p-3 text-sm text-danger-600">{error}</p>}
            <button className="btn-dark mt-6 h-12 w-full" disabled={busy || code.length !== 6}>{busy ? <Spinner /> : "تأیید"}</button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={<PageLoader />}><LoginInner /></Suspense>;
}
