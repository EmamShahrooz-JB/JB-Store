"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { faDigits, toLatinDigits } from "@/lib/format";

export type VerifyTone = "success" | "warning" | "danger" | "info" | "brand";

const TONES: Record<VerifyTone, { ring: string; medal: string; chip: string; glow: string }> = {
  success: { ring: "text-mint-600", medal: "from-mint-500 to-brand-500", chip: "bg-mint-100 text-mint-600", glow: "bg-mint-500/25" },
  warning: { ring: "text-sun-600", medal: "from-sun-400 to-[#ff8a3d]", chip: "bg-sun-100 text-sun-700", glow: "bg-sun-500/25" },
  danger: { ring: "text-danger-600", medal: "from-danger-500 to-bubble-500", chip: "bg-danger-50 text-danger-600", glow: "bg-danger-500/20" },
  info: { ring: "text-ink-600", medal: "from-brand-400 to-brand-600", chip: "bg-ink-100 text-ink-700", glow: "bg-brand-400/25" },
  brand: { ring: "text-brand-700", medal: "from-brand-500 to-bubble-500", chip: "bg-brand-50 text-brand-700", glow: "bg-brand-500/25" },
};

/** One visual language for every email-verification state, on every page. */
export function VerifyStateCard({
  tone = "brand", icon, chip, title, description, actions, footer, children, busy,
}: {
  tone?: VerifyTone;
  icon: string;
  chip: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  children?: React.ReactNode;
  busy?: boolean;
}) {
  const t = TONES[tone];
  return (
    <section className="card relative overflow-hidden p-6 sm:p-8 md:p-10" aria-busy={busy || undefined}>
      {/* soft aurora behind the medallion — decorative only */}
      <div aria-hidden className={`pointer-events-none absolute -top-24 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full blur-3xl ${t.glow}`} />
      <div className="relative flex flex-col items-center text-center">
        <span className={`clay-icon mb-5 h-20 w-20 animate-pop bg-gradient-to-br ${t.medal} text-white`}>
          <Icon name={icon} className="h-9 w-9" />
        </span>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${t.chip}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${t.ring} bg-current`} />
          {chip}
        </span>
        <h1 className="mt-3 text-xl font-black leading-8 sm:text-2xl">{title}</h1>
        {description && <div className="mt-3 max-w-md text-sm leading-8 text-ink-500">{description}</div>}
        {children && <div className="mt-6 w-full">{children}</div>}
        {actions && <div className="mt-7 flex w-full flex-col-reverse gap-3 sm:flex-row-reverse sm:justify-center">{actions}</div>}
        {footer && <div className="mt-6 w-full text-xs leading-6 text-ink-400">{footer}</div>}
      </div>
    </section>
  );
}

/** Three quiet steps: request → open the link → verified. Orientation cues, not a wizard. */
export function VerifyProgress({ step }: { step: 1 | 2 | 3 }) {
  const labels = ["درخواست ایمیل", "باز کردن لینک", "تأیید نهایی"];
  return (
    <ol className="mx-auto flex w-full max-w-md items-start gap-1" aria-label="مراحل تأیید ایمیل">
      {labels.map((label, i) => {
        const n = (i + 1) as 1 | 2 | 3;
        // step 3 is the finished state, so all three read as done rather than "3 pending".
        const done = step === 3 || n < step, active = step !== 3 && n === step;
        return (
          <li key={label} className="flex flex-1 flex-col items-center gap-2">
            <div className="flex w-full items-center" aria-hidden>
              <span className={`h-0.5 flex-1 rounded-full ${i === 0 ? "opacity-0" : done || active ? "bg-brand-300" : "bg-ink-200"}`} />
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-black transition
                ${done ? "bg-brand-solid text-white" : active ? "bg-brand-100 text-brand-700 ring-2 ring-brand-300" : "bg-ink-100 text-ink-400"}`}>
                {done ? <Icon name="check" className="h-4 w-4" /> : faDigits(n)}
              </span>
              <span className={`h-0.5 flex-1 rounded-full ${i === labels.length - 1 ? "opacity-0" : done ? "bg-brand-300" : "bg-ink-200"}`} />
            </div>
            <span className={`text-[11px] font-bold ${active ? "text-ink-800" : "text-ink-400"}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Six separate cells with real keyboard behaviour: paste a code from the email,
 * backspace across cells, arrows to move. The value is ASCII digits only, so the
 * backend validator never sees Persian numerals.
 */
export function EmailCodeInput({
  value, onChange, onComplete, disabled, invalid, autoFocus, label = "کد شش‌رقمی ایمیل",
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  label?: string;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [focus, setFocus] = useState(-1);
  const digits = value.padEnd(6, " ").slice(0, 6).split("");

  const setAt = useCallback((i: number, d: string) => {
    const next = value.padEnd(6, " ").split("");
    next[i] = d || " ";
    const joined = next.join("").replace(/\s/g, "");
    onChange(joined);
    return joined;
  }, [value, onChange]);

  const put = (i: number, raw: string) => {
    const clean = toLatinDigits(raw).replace(/[^0-9]/g, "");
    if (!clean) { setAt(i, ""); return; }
    if (clean.length > 1) {                     // paste of "482 915" or the whole code
      const start = i;
      const merged = (value.slice(0, start) + clean).slice(0, 6).replace(/[^0-9]/g, "");
      onChange(merged);
      const focusAt = Math.min(merged.length, 5);
      refs.current[focusAt]?.focus();
      if (merged.length === 6) onComplete?.(merged);
      return;
    }
    const joined = setAt(i, clean);
    const nextEmpty = Math.min(i + 1, 5);
    refs.current[nextEmpty]?.focus();
    if (joined.length === 6) onComplete?.(joined);
  };

  useEffect(() => { if (autoFocus) refs.current[value.length % 6]?.focus(); }, [autoFocus, value.length]);

  return (
    <div>
      <div role="group" aria-label={label} dir="ltr" className={`flex justify-center gap-2 sm:gap-2.5 ${invalid ? "animate-wiggle" : ""}`}>
        {digits.map((d, i) => (
          <input
            key={i}
            ref={el => { refs.current[i] = el; }}
            value={d.trim()}
            onChange={e => put(i, e.target.value)}
            onKeyDown={e => {
              if (e.key === "Backspace" && !d.trim() && i > 0) { e.preventDefault(); refs.current[i - 1]?.focus(); setAt(i - 1, ""); }
              else if (e.key === "ArrowLeft" && i < 5) refs.current[i + 1]?.focus();
              else if (e.key === "ArrowRight" && i > 0) refs.current[i - 1]?.focus();
            }}
            onFocus={() => setFocus(i)}
            onBlur={() => setFocus(f => (f === i ? -1 : f))}
            onPaste={e => { e.preventDefault(); put(i, e.clipboardData.getData("text")); }}
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label={`رقم ${i + 1} از 6`}
            maxLength={1}
            disabled={disabled}
            className={`h-16 w-12 rounded-2xl border-2 bg-surface text-center text-[26px] font-black tabular-nums text-ink-900
              shadow-[inset_0_2px_4px_rgb(82_48_214/0.07)] outline-none transition
              disabled:opacity-50 sm:h-[68px] sm:w-[54px] sm:text-[28px]
              ${invalid ? "border-danger-500 bg-danger-50" : "border-ink-200"}
              ${focus === i ? "border-brand-400 ring-4 ring-brand-100" : ""}
              focus-visible:border-brand-500`}
          />
        ))}
      </div>
      <p className="mt-3 text-center text-[11px] text-ink-400">می‌توانید کد را از ایمیل کپی و در کادر اول بچسبانید.</p>
    </div>
  );
}

/** "۲۳ دقیقه" / "۵۸ ثانیه" — never a raw number the reader has to convert. */
export function remainingLabel(seconds: number): string {
  if (seconds <= 0) return "پایان‌یافته";
  if (seconds < 60) return `${faDigits(seconds)} ثانیه`;
  return `${faDigits(Math.floor(seconds / 60))} دقیقه`;
}

/** Counts down to an absolute deadline (epoch ms). Stable across re-renders. */
export function useCountdownTo(deadline: number | null) {
  const [left, setLeft] = useState(() => (deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 0));
  useEffect(() => {
    if (!deadline) { setLeft(0); return; }
    const tick = () => setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [deadline]);
  return left;
}

/** Countdown that survives re-renders and reports when it reaches zero. */
export function useCountdown(initial: number, onDone?: () => void) {
  const [left, setLeft] = useState(Math.max(0, Math.floor(initial)));
  const done = useRef(false);
  useEffect(() => { setLeft(Math.max(0, Math.floor(initial))); done.current = false; }, [initial]);
  useEffect(() => {
    if (left <= 0) {
      if (!done.current) { done.current = true; onDone?.(); }
      return;
    }
    const t = setTimeout(() => setLeft(v => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(t);
  }, [left, onDone]);
  return left;
}
