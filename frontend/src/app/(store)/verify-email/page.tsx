"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { useSession } from "@/components/providers";
import { PageLoader, Spinner } from "@/components/ui";
import { VerifyProgress, VerifyStateCard, useCountdown } from "@/components/verify-email";
import { api, ApiError } from "@/lib/api";
import { faDigits } from "@/lib/format";

type Phase = "reading" | "checking" | "verified" | "expired" | "used" | "invalid" | "error" | "idle";
type Status = { email: string | null; verified: boolean; sending_enabled: boolean; status: string; retry_after: number };

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Maps a confirm failure to the state the page shows. Never surfaces a raw backend message. */
function phaseFor(err: unknown): Phase {
  if (err instanceof ApiError) {
    if (err.code === "email_token_expired") return "expired";
    if (err.code === "email_token_used") return "used";
    if (err.code === "email_token_invalid") return "invalid";
  }
  return "error";
}

export default function VerifyEmailLink() {
  const { user, loading, refresh } = useSession();
  const started = useRef(false);
  const [phase, setPhase] = useState<Phase>("reading");
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [mailFailed, setMailFailed] = useState("");

  // ---------------------------------------------------------------- confirm
  const confirm = useCallback(async (proof: string) => {
    setPhase("checking");
    setMailFailed("");
    try {
      await api("/auth/email/confirm", { body: { token: proof } });
      setPhase("verified");
      setToken("");
      await refresh().catch(() => {});
    } catch (e) {
      setPhase(phaseFor(e));
    }
  }, [refresh]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const raw = new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
    // The proof leaves the address bar before any other work, so it cannot leak
    // through history, referrers or screenshots of the URL.
    window.history.replaceState(null, "", window.location.pathname);
    if (!raw) { setPhase("idle"); return; }
    if (!TOKEN_RE.test(raw)) { setPhase("invalid"); return; }
    setToken(raw);
    void confirm(raw);
  }, [confirm]);

  // Status is only fetched for a signed-in visitor; the public page never probes accounts.
  useEffect(() => {
    if (loading || !user || phase !== "idle") return;
    api<Status>("/auth/email/status").then(setStatus).catch(() => {});
  }, [user, loading, phase]);

  const cooldown = useCountdown(status?.retry_after ?? 0);

  async function resend() {
    setBusy(true); setNotice(""); setMailFailed("");
    try {
      const r = await api<{ status: string; retry_after: number }>("/auth/email/request", { body: {} });
      if (r.status === "verified") { setPhase("verified"); return; }
      setNotice("لینک تازه در صف ارسال است؛ تا یک دقیقه آینده صندوق ورودی را ببینید.");
      setStatus(s => s ? { ...s, retry_after: r.retry_after, status: "queued" } : s);
      await refresh().catch(() => {});
    } catch (e) {
      setMailFailed(e instanceof ApiError ? e.message : "درخواست ارسال نشد. دوباره تلاش کنید.");
    } finally { setBusy(false); }
  }

  const emailOrEmpty = user?.email || "";

  // ---------------------------------------------------------------- views
  if (phase === "reading" || loading) {
    return <Shell><PageLoader /></Shell>;
  }

  if (phase === "checking") {
    return (
      <Shell>
        <section className="card relative overflow-hidden p-8 text-center md:p-12" aria-busy="true" aria-live="polite">
          <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full bg-brand-500/25 blur-3xl" />
          <div className="relative flex flex-col items-center">
            <span className="clay-icon mb-5 h-20 w-20 animate-float bg-gradient-to-br from-brand-500 to-bubble-500 text-white">
              <Icon name="security" className="h-9 w-9" />
            </span>
            <span className="inline-flex items-center rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
              در حال بررسی لینک
            </span>
            <h1 className="mt-3 text-xl font-black sm:text-2xl">در حال تأیید ایمیل شما…</h1>
            <p className="mt-3 max-w-sm text-sm leading-8 text-ink-500">
              لینک یک‌بارمصرف را بررسی می‌کنیم؛ چند لحظه صبر کنید و این صفحه را نبندید.
            </p>
            <div className="mt-6 flex items-center gap-2 text-sm font-bold text-brand-700"><Spinner /> یک لحظه…</div>
          </div>
        </section>
      </Shell>
    );
  }

  if (phase === "verified") {
    return (
      <Shell>
        <VerifyStateCard
          tone="success" icon="verified_user" chip="تأیید شد"
          title="ایمیل شما با موفقیت تأیید شد"
          description={<>مالکیت این نشانی ثبت شد. از این به بعد اعلان‌های سفارش، پرداخت و امنیت حساب فقط به همین ایمیل می‌رسد.</>}
          actions={<>
            <Link href={user ? "/account" : "/login?next=%2Faccount"} className="btn-primary w-full sm:w-auto">
              {user ? "رفتن به حساب کاربری" : "ورود به حساب کاربری"}
            </Link>
            <Link href="/" className="btn-outline w-full sm:w-auto">ادامهٔ خرید</Link>
          </>}
          footer={<span className="inline-flex items-center gap-1.5"><Icon name="lock" className="h-3.5 w-3.5" /> هیچ‌وقت کد تأیید را با کسی به اشتراک نگذارید.</span>}
        >
          <VerifyProgress step={3} />
        </VerifyStateCard>
      </Shell>
    );
  }

  if (phase === "expired") {
    return (
      <Shell>
        <VerifyStateCard
          tone="warning" icon="schedule" chip="منقضی شده"
          title="اعتبار این لینک تمام شده است"
          description={<>هر لینک ۳۰ دقیقه اعتبار دارد. لینک تازه بگیرید؛ با ارسال بعدی، لینک‌های قدیمی باطل می‌شوند.</>}
          actions={<>
            {user
              ? <button onClick={resend} disabled={busy || cooldown > 0} className="btn-primary w-full sm:w-auto">
                  {busy ? <Spinner /> : cooldown > 0 ? `ارسال دوباره تا ${faDigits(cooldown)} ثانیه` : "ارسال لینک تازه"}
                </button>
              : <Link href="/login?next=%2Faccount%2Fverify-email" className="btn-primary w-full sm:w-auto">ورود و دریافت لینک تازه</Link>}
            <Link href="/help" className="btn-outline w-full sm:w-auto">راهنمایی می‌خواهم</Link>
          </>}
          footer={notice || mailFailed ? <span role="status">{notice || mailFailed}</span> : undefined}
        />
      </Shell>
    );
  }

  if (phase === "used") {
    return (
      <Shell>
        <VerifyStateCard
          tone="info" icon="history" chip="قبلاً استفاده شده"
          title="این لینک قبلاً استفاده شده است"
          description={<>هر لینک فقط یک‌بار کار می‌کند. اگر ایمیل شما تأیید شده، کاری لازم نیست؛ وگرنه لینک تازه بگیرید.</>}
          actions={<>
            <Link href={user ? "/account" : "/login?next=%2Faccount"} className="btn-primary w-full sm:w-auto">
              {user ? "مشاهدهٔ وضعیت حساب" : "ورود به حساب"}
            </Link>
            <Link href={user ? "/account/verify-email" : "/login?next=%2Faccount%2Fverify-email"} className="btn-outline w-full sm:w-auto">
              درخواست لینک تازه
            </Link>
          </>}
        />
      </Shell>
    );
  }

  if (phase === "invalid") {
    return (
      <Shell>
        <VerifyStateCard
          tone="danger" icon="link" chip="نامعتبر"
          title="این لینک تأیید معتبر نیست"
          description={<>معمولاً یعنی لینک در ایمیل شکسته شده است. لینک را کامل کپی کنید یا از حساب کاربری لینک تازه بگیرید.</>}
          actions={<>
            <Link href={user ? "/account/verify-email" : "/login?next=%2Faccount%2Fverify-email"} className="btn-primary w-full sm:w-auto">
              دریافت لینک تازه
            </Link>
            <Link href="/help" className="btn-outline w-full sm:w-auto">راهنما</Link>
          </>}
          footer={<>هیچ اطلاعات دیگری دربارهٔ حساب شما در این صفحه نمایش داده نمی‌شود.</>}
        />
      </Shell>
    );
  }

  if (phase === "error") {
    return (
      <Shell>
        <VerifyStateCard
          tone="danger" icon="warning" chip="خطا در تأیید"
          title="تأیید انجام نشد"
          description={<>ارتباط با سرور برقرار نشد. لینک شما مصرف نشده است؛ همین حالا دوباره تلاش کنید.</>}
          actions={<>
            <button onClick={() => token && confirm(token)} disabled={!token} className="btn-primary w-full sm:w-auto">تلاش دوباره</button>
            <Link href="/help" className="btn-outline w-full sm:w-auto">گزارش مشکل</Link>
          </>}
          footer={!token ? "اگر لینک از نشانی پاک شده، از حساب کاربری لینک تازه بگیرید." : undefined}
        />
      </Shell>
    );
  }

  // ---------------------------------------------------------------- idle
  const pending = !!user && !user.email_verified;
  return (
    <Shell>
      <VerifyStateCard
        tone={pending ? "brand" : "info"}
        icon={pending ? "security" : "link"}
        chip={pending ? "در انتظار تأیید" : "بدون لینک"}
        title={pending ? "ایمیل شما هنوز تأیید نشده است" : "تأیید ایمیل با لینک داخل ایمیل انجام می‌شود"}
        description={
          pending
            ? <>{emailOrEmpty ? <b dir="ltr" className="break-all font-bold text-ink-800">{emailOrEmpty}</b> : "نشانی ایمیل حساب"} هنوز تأیید نشده است.
                اگر ایمیل تأیید را دارید، روی دکمهٔ «تأیید ایمیل من» در آن بزنید؛ در غیر این صورت از دکمهٔ زیر لینک تازه بگیرید.</>
            : <>این صفحه برای تکمیل تأیید از روی لینک ایمیل است. اگر تازه ثبت‌نام کرده‌اید، صندوق ورودی همان ایمیل را باز کنید و روی دکمهٔ تأیید بزنید.</>
        }
        actions={
          pending
            ? <>
                <Link href="/account/verify-email" className="btn-primary w-full sm:w-auto">ورود کد شش‌رقمی</Link>
                <button onClick={resend} disabled={busy || cooldown > 0 || !status?.sending_enabled} className="btn-outline w-full sm:w-auto">
                  {busy ? <Spinner /> : cooldown > 0 ? `ارسال دوباره تا ${faDigits(cooldown)} ثانیه` : "ارسال دوبارهٔ لینک"}
                </button>
              </>
            : <>
                <Link href={user ? "/account" : "/login?next=%2Faccount"} className="btn-primary w-full sm:w-auto">
                  {user ? "رفتن به حساب کاربری" : "ورود به حساب کاربری"}
                </Link>
                <Link href="/help" className="btn-outline w-full sm:w-auto">راهنما</Link>
              </>
        }
        footer={
          <>
            {pending && status && !status.sending_enabled && <span className="block text-sun-700">ارسال ایمیل موقتاً غیرفعال است؛ بعداً تلاش کنید.</span>}
            {notice && <span role="status" className="block text-mint-600">{notice}</span>}
            {mailFailed && <span role="status" className="block text-danger-600">{mailFailed}</span>}
            <span className="mt-1 block">این صفحه را می‌توانید ببندید؛ تأیید از همان ایمیل کامل می‌شود.</span>
          </>
        }
      >
        {pending && <VerifyProgress step={2} />}
      </VerifyStateCard>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-[68vh] w-full max-w-xl items-center px-4 py-10 sm:py-14">
      <div className="w-full animate-rise">{children}</div>
    </main>
  );
}
