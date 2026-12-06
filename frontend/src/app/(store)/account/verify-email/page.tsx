"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { useSession } from "@/components/providers";
import { PageLoader, Spinner } from "@/components/ui";
import { EmailCodeInput, VerifyProgress, remainingLabel, useCountdown, useCountdownTo } from "@/components/verify-email";
import { api, ApiError } from "@/lib/api";
import { faDateTime, faDigits } from "@/lib/format";

type Status = {
  email: string | null; verified: boolean; verified_at: string | null; sending_enabled: boolean;
  status: string; retry_after: number; expires_at: string | null; cooldown_seconds?: number;
};

// Every delivery state gets one plain sentence. The user should never have to read
// an internal status word ("uncertain", "locked") to know what to do next.
const DELIVERY: Record<string, { text: string; tone: "info" | "ok" | "warn" | "bad" }> = {
  not_requested: { text: "هنوز لینک تأییدی برای این نشانی فرستاده نشده است.", tone: "info" },
  queued: { text: "ایمیل تأیید در صف ارسال است؛ معمولاً در چند ثانیه می‌رسد.", tone: "info" },
  sent: { text: "ایمیل تأیید ارسال شد. اگر نبود، پوشهٔ هرزنامه را هم ببینید.", tone: "ok" },
  uncertain: { text: "نتیجهٔ ارسال مشخص نیست. اگر ایمیل رسید از همان استفاده کنید؛ ارسال خودکار تکرار نمی‌شود.", tone: "warn" },
  failed: { text: "ارسال ایمیل انجام نشد. با دکمهٔ بالا یک لینک تازه بگیرید.", tone: "bad" },
  expired: { text: "اعتبار لینک قبلی تمام شده است؛ لینک تازه بگیرید.", tone: "warn" },
  cancelled: { text: "لینک قبلی باطل شده است (نشانی عوض شد یا لینک تازه فرستادید).", tone: "info" },
  locked: { text: "تعداد تلاش‌های کد زیاد شد. یک کد تازه درخواست کنید.", tone: "bad" },
  verified: { text: "این نشانی تأیید شده است.", tone: "ok" },
};

export default function VerifyEmailAccount() {
  const { user, refresh } = useSession();
  const [data, setData] = useState<Status | null>(null);
  const [ready, setReady] = useState(false);
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"mail" | "code" | "">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [codeError, setCodeError] = useState(false);

  const load = useCallback(async () => {
    const r = await api<Status>("/auth/email/status");
    setData(r);
    setEmail(e => (e && editing ? e : r.email || ""));
    return r;
  }, [editing]);

  useEffect(() => {
    load().catch(e => setError(e instanceof ApiError ? e.message : "وضعیت ایمیل دریافت نشد.")).finally(() => setReady(true));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // While a message is queued, poll quietly until the worker reports a result.
  useEffect(() => {
    if (data?.status !== "queued") return;
    const t = setTimeout(() => { load().catch(() => {}); }, 5000);
    return () => clearTimeout(t);
  }, [data, load]);

  const cooldown = useCountdown(data?.retry_after ?? 0);
  const linkDeadline = useMemo(
    () => (data?.expires_at && !data.verified ? new Date(data.expires_at).getTime() : null),
    [data?.expires_at, data?.verified],
  );
  const linkLeft = useCountdownTo(linkDeadline);

  const current = (data?.email || "").trim().toLowerCase();
  const typed = email.trim().toLowerCase();
  const changed = !!typed && typed !== current;
  const verified = !!data?.verified;
  const delivery = DELIVERY[data?.status || "not_requested"] || DELIVERY.not_requested;

  async function requestMail(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy("mail"); setError(""); setNotice(""); setCodeError(false);
    try {
      const body: Record<string, string> = {};
      if (changed) body.email = typed;
      const r = await api<{ status: string; retry_after: number; expires_in?: number }>("/auth/email/request", { body });
      if (r.status === "verified") {
        setNotice("این ایمیل از قبل تأیید شده است.");
      } else {
        setNotice(changed ? "نشانی ذخیره شد و لینک تأیید برای آن ارسال می‌شود." : "لینک تازه در صف ارسال است. لینک‌های قبلی باطل شدند.");
        setEditing(false);
      }
      await load(); await refresh().catch(() => {});
    } catch (err) {
      const e2 = err as ApiError;
      setError(e2.message);
      const d = e2.details as { retry_after?: number } | undefined;
      if (d?.retry_after) setData(s => (s ? { ...s, retry_after: d.retry_after! } : s));
    } finally { setBusy(""); }
  }

  async function submitCode(value: string) {
    if (busy || value.length !== 6) return;
    setBusy("code"); setError(""); setNotice(""); setCodeError(false);
    try {
      await api("/auth/email/confirm-code", { body: { code: value } });
      setCode("");
      setNotice("ایمیل شما تأیید شد.");
      await load(); await refresh().catch(() => {});
    } catch (err) {
      setCodeError(true);
      setError((err as Error).message);
      setCode("");
    } finally { setBusy(""); }
  }

  const resendLabel = useMemo(() => {
    if (cooldown > 0) return `ارسال دوباره تا ${faDigits(cooldown)} ثانیه`;
    if (!current) return "ثبت ایمیل و ارسال لینک تأیید";
    if (changed) return "ذخیرهٔ نشانی تازه و ارسال لینک";
    return verified ? "تأییدشده" : "ارسال دوبارهٔ لینک تأیید";
  }, [cooldown, current, changed, verified]);

  // Every hook runs before this guard, so the hook order never changes between renders.
  if (!ready) return <PageLoader />;

  const mailDisabled = busy !== "" || !data?.sending_enabled || cooldown > 0 || (verified && !changed) || !typed;

  return (
    <div className="space-y-5">
      {/* ---------------------------------------------------------------- hero */}
      <section className="card relative overflow-hidden p-6 md:p-8">
        <div aria-hidden className={`pointer-events-none absolute -left-16 -top-20 h-52 w-52 rounded-full blur-3xl ${verified ? "bg-mint-500/25" : "bg-brand-500/20"}`} />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
          <span className={`clay-icon h-16 w-16 shrink-0 animate-pop bg-gradient-to-br text-white ${verified ? "from-mint-500 to-brand-500" : "from-brand-500 to-bubble-500"}`}>
            <Icon name={verified ? "verified_user" : "security"} className="h-7 w-7" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-black sm:text-xl">تأیید آدرس ایمیل</h1>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${verified ? "bg-mint-100 text-mint-600" : "bg-brand-50 text-brand-700"}`}>
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {verified ? "تأیید شده" : "تأیید نشده"}
              </span>
            </div>
            {user?.email ? (
              <p className="mt-1.5 text-sm text-ink-500">
                <span dir="ltr" className="font-bold text-ink-800 break-all">{user.email}</span>
                {verified && data?.verified_at && <span className="mr-2 text-xs text-ink-400">— {faDateTime(data.verified_at)}</span>}
              </p>
            ) : (
              <p className="mt-1.5 text-sm text-ink-500">هنوز نشانی ایمیلی ثبت نشده است. یکی اضافه کنید تا اعلان‌های مهم را از دست ندهید.</p>
            )}
          </div>
        </div>
        {!verified && <div className="relative mt-6"><VerifyProgress step={data?.status === "sent" || data?.status === "queued" ? 2 : 1} /></div>}
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          {/* -------------------------------------------------------- address + resend */}
          {!verified || editing ? (
            <form onSubmit={requestMail} className="card space-y-4 p-6">
              <div className="flex items-center gap-2">
                <span className="clay-icon h-9 w-9 rounded-xl bg-brand-50 text-brand-700"><Icon name="link" className="h-4 w-4" /></span>
                <h2 className="text-sm font-black">{current ? "تغییر نشانی یا دریافت لینک تازه" : "افزودن نشانی ایمیل"}</h2>
              </div>
              <div>
                <label htmlFor="verification-email" className="label">آدرس ایمیل</label>
                <input
                  id="verification-email" type="email" autoComplete="email" required maxLength={255}
                  className="input ltr" placeholder="name@example.com"
                  value={email} onChange={e => setEmail(e.target.value)}
                />
                {verified && changed && (
                  <p className="mt-2 rounded-xl bg-sun-100 px-3 py-2 text-xs leading-6 text-sun-700">
                    با تغییر نشانی، تأیید فعلی حذف می‌شود و باید نشانی تازه را تأیید کنید.
                  </p>
                )}
              </div>
              <button className="btn-primary w-full" disabled={mailDisabled}>
                {busy === "mail" ? <Spinner /> : resendLabel}
              </button>
              <p className="text-xs leading-6 text-ink-400">
                لینک تأیید ۳۰ دقیقه اعتبار دارد، فقط یک‌بار قابل استفاده است و ارسال دوباره لینک قبلی را باطل می‌کند.
              </p>
              {data && !data.sending_enabled && (
                <p role="status" className="rounded-xl bg-sun-100 p-3 text-xs leading-6 text-sun-700">
                  ارسال ایمیل موقتاً غیرفعال است. ورود و بقیهٔ امکانات حساب بدون مشکل کار می‌کند.
                </p>
              )}
            </form>
          ) : (
            <section className="card p-6">
              <div className="flex items-start gap-3">
                <span className="clay-icon h-9 w-9 shrink-0 rounded-xl bg-mint-100 text-mint-600"><Icon name="check" className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <h2 className="text-sm font-black">این نشانی تأیید شده است</h2>
                  <p className="mt-1 text-xs leading-6 text-ink-500">
                    اعلان‌های سفارش، پرداخت و امنیت حساب به همین ایمیل می‌رسد. اگر نشانی را عوض می‌کنید، تأیید تازه لازم است.
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <button type="button" className="btn-outline w-full sm:w-auto" onClick={() => { setEditing(true); setError(""); setNotice(""); }}>
                  <Icon name="edit" className="h-4 w-4" /> تغییر نشانی ایمیل
                </button>
                <Link href="/account/security" className="btn-outline w-full sm:w-auto">تنظیمات امنیتی</Link>
              </div>
            </section>
          )}

          {/* -------------------------------------------------------- code entry */}
          {/* Nothing to type into until an address exists: an empty, permanently
              disabled card is noise, so it appears only with a real destination. */}
          {!verified && data?.email && (
            <section className="card space-y-4 p-6">
              <div className="flex items-center gap-2">
                <span className="clay-icon h-9 w-9 rounded-xl bg-brand-50 text-brand-700"><Icon name="key" className="h-4 w-4" /></span>
                <div>
                  <h2 className="text-sm font-black">تأیید با کد شش‌رقمی</h2>
                  <p className="text-xs text-ink-400">کد داخل ایمیل را وارد کنید؛ نیازی به باز کردن لینک نیست.</p>
                </div>
              </div>

              <EmailCodeInput
                value={code}
                onChange={v => { setCode(v); if (codeError) setCodeError(false); }}
                onComplete={submitCode}
                disabled={busy === "code"}
                invalid={codeError}
                autoFocus={false}
              />

              <button
                type="button"
                onClick={() => submitCode(code)}
                className="btn-primary w-full"
                disabled={busy !== "" || code.length !== 6}
              >
                {busy === "code" ? <Spinner /> : "تأیید کد"}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-3 text-xs text-ink-400">
                <span>{data?.expires_at && linkLeft > 0 ? `اعتبار لینک فعلی: ${remainingLabel(linkLeft)}` : "برای دریافت کد، لینک تأیید بفرستید."}</span>
                <Link href="/help" className="font-bold text-brand-700">کد را پیدا نمی‌کنم</Link>
              </div>
            </section>
          )}

          {(error || notice) && (
            <p role={error ? "alert" : "status"}
               className={`card p-4 text-sm leading-7 ${error ? "text-danger-600" : "text-mint-600"}`}>
              {error || notice}
            </p>
          )}

          {/* A verified address has nothing left to poll: the hero already says so. */}
          {!verified && (
          <section className="card p-5">
            <div className="flex items-center gap-2 text-xs font-bold">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${
                delivery.tone === "ok" ? "bg-mint-100 text-mint-600" :
                delivery.tone === "warn" ? "bg-sun-100 text-sun-700" :
                delivery.tone === "bad" ? "bg-danger-50 text-danger-600" : "bg-ink-100 text-ink-700"}`}>
                <Icon name={delivery.tone === "ok" ? "check" : delivery.tone === "info" ? "info" : "warning"} className="h-3.5 w-3.5" />
                وضعیت ارسال
              </span>
            </div>
            <p className="mt-2 text-sm leading-7 text-ink-600">{delivery.text}</p>
            <div className="mt-3 flex items-center gap-2">
              <button type="button" onClick={() => { setError(""); load().catch(() => setError("وضعیت به‌روز نشد.")); }} className="btn-outline w-full sm:w-auto">
                <Icon name="refresh" className="h-4 w-4" /> بررسی دوباره
              </button>
            </div>
          </section>
          )}
        </div>

        {/* -------------------------------------------------------- aside */}
        <aside className="space-y-4">
          <section className="card p-5">
            <h2 className="text-sm font-black">چرا تأیید ایمیل؟</h2>
            <ul className="mt-3 space-y-3 text-xs leading-6 text-ink-500">
              <li className="flex gap-2"><Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                فقط صاحب ایمیل می‌تواند اعلان سفارش و لینک‌های حساس را بگیرد.</li>
              <li className="flex gap-2"><Icon name="schedule" className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                هر لینک ۳۰ دقیقه و یک‌بار اعتبار دارد؛ کد هم بعد از ۵ تلاش اشتباه قفل می‌شود.</li>
              <li className="flex gap-2"><Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                کارمندان جی‌بی استور هیچ‌وقت از شما کد تأیید نمی‌خواهند.</li>
            </ul>
          </section>
          <section className="card p-5">
            <h2 className="text-sm font-black">ایمیل نیامده؟</h2>
            <ol className="mt-3 list-inside list-decimal space-y-2 text-xs leading-6 text-ink-500">
              <li>پوشهٔ هرزنامه و تب «تبلیغات» را ببینید.</li>
              <li>درستی نشانی را بررسی کنید؛ با تغییر آن، لینک تازه لازم است.</li>
              <li>کمی صبر کنید: ارسال دوباره هر ۶۰ ثانیه یک‌بار مجاز است.</li>
            </ol>
            <Link href="/help" className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-brand-700">
              <Icon name="support_agent" className="h-4 w-4" /> گفتگو با پشتیبانی
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
