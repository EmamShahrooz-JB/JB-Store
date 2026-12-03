"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { faDate, faDigits, percent, toman } from "@/lib/format";
import type { Campaign, PublicCoupon } from "@/lib/types";
import { Icon } from "./Icon";
import { CopyButton } from "./ui";

export { ACCENTS, accentOf } from "@/lib/promo";
import { accentOf } from "@/lib/promo";

/** Live countdown (client clock) to an ISO date; renders nothing when the date has passed. */
export function Countdown({ to, onDone, compact }: { to: string; onDone?: () => void; compact?: boolean }) {
  const target = new Date(to).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { if (now !== null && now >= target) onDone?.(); }, [now, target, onDone]);
  if (now === null) return <span className="inline-block h-5 w-28 rounded-lg bg-white/20" aria-hidden="true" />;
  const left = Math.max(0, Math.floor((target - now) / 1000));
  if (!left) return null;
  const d = Math.floor(left / 86400), h = Math.floor((left % 86400) / 3600), m = Math.floor((left % 3600) / 60), s = left % 60;
  const pad = (n: number) => faDigits(String(n).padStart(2, "0"));
  if (compact) return <span className="tabular-nums">{d > 0 && `${faDigits(d)} روز و `}{pad(h)}:{pad(m)}:{pad(s)}</span>;
  return (
    <span className="inline-flex items-center gap-1.5 tabular-nums" role="timer" aria-label="زمان باقی‌مانده">
      {[[d, "روز"], [h, "ساعت"], [m, "دقیقه"], [s, "ثانیه"]].map(([v, l]) => (
        <span key={l as string} className="flex min-w-12 flex-col items-center rounded-xl bg-white/15 px-2 py-1 backdrop-blur-sm">
          <b className="text-base leading-6">{pad(v as number)}</b><span className="text-[10px] opacity-80">{l}</span>
        </span>
      ))}
    </span>
  );
}

export function couponValue(c: PublicCoupon) {
  return c.type === "percent" ? `${percent(c.value)} تخفیف` : `${toman(c.value)} تخفیف`;
}

/** Ticket-style coupon card with copy action and all conditions spelled out (no hidden rules). */
export function CouponCard({ c, applyHref = "/cart" }: { c: PublicCoupon; applyHref?: string }) {
  const soon = c.ends_at && new Date(c.ends_at).getTime() - Date.now() < 3 * 86400_000;
  return (
    <article className="card group relative flex min-w-0 overflow-hidden transition hover:-translate-y-0.5">
      <div className={`on-dark flex w-28 shrink-0 flex-col items-center justify-center gap-1 bg-gradient-to-b p-3 text-center text-white sm:w-32 ${c.personal ? "from-bubble-500 to-royal-700" : "from-brand-500 to-royal-700"}`}>
        <Icon name={c.personal ? "gift" : "percent"} className="h-6 w-6 opacity-90" />
        <b className="text-lg leading-7">{c.type === "percent" ? percent(c.value) : toman(c.value, false)}</b>
        <span className="text-[11px] opacity-85">{c.type === "percent" ? "تخفیف" : "تومان تخفیف"}</span>
      </div>
      <span aria-hidden="true" className="absolute right-[6.6rem] top-0 h-full border-r-2 border-dashed border-ink-100 sm:right-[7.6rem]" />
      <div className="min-w-0 flex-1 p-4 pr-5">
        <div className="flex flex-wrap items-center gap-2">
          {c.personal && <span className="chip bg-bubble-100 text-bubble-500">ویژهٔ شما</span>}
          {soon && <span className="chip bg-danger-50 text-danger-600"><Icon name="clock" className="h-3.5 w-3.5" /> رو به پایان</span>}
        </div>
        <p className="mt-1.5 line-clamp-2 text-sm font-bold leading-7 text-ink-800">{c.description || couponValue(c)}</p>
        <ul className="mt-1 space-y-0.5 text-xs leading-6 text-ink-500">
          {c.min_order_amount && Number(c.min_order_amount) > 0 && <li>حداقل خرید: {toman(c.min_order_amount)}</li>}
          {c.max_discount && <li>سقف تخفیف: {toman(c.max_discount)}</li>}
          {c.scope.length > 0 && <li className="line-clamp-1">فقط برای: {c.scope.join("، ")}</li>}
          {c.ends_at && <li>اعتبار تا {faDate(c.ends_at)}</li>}
          {c.remaining !== null && c.remaining <= 50 && <li className="font-bold text-sun-700">فقط {faDigits(c.remaining)} استفادهٔ دیگر</li>}
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="ltr rounded-xl bg-ink-50 px-3 py-1.5 text-sm font-black tracking-widest text-ink-800">{c.code}</code>
          <CopyButton text={c.code} label="کپی کد" />
          <Link href={applyHref} className="btn-ghost h-9 px-3 text-xs">استفاده در سبد</Link>
        </div>
      </div>
    </article>
  );
}

export function CampaignCard({ c }: { c: Campaign }) {
  const a = accentOf(c.accent);
  return (
    <Link href={`/campaigns/${c.slug}`} className="card group relative block min-w-0 overflow-hidden transition hover:-translate-y-1">
      <div className={`relative flex h-40 flex-col justify-end bg-gradient-to-br p-5 text-white ${a.bg}`}>
        {c.banner_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.banner_url} alt="" className="absolute inset-0 h-full w-full object-cover opacity-35 mix-blend-overlay transition duration-500 group-hover:scale-105" />
        )}
        <span aria-hidden="true" className="pointer-events-none absolute -left-8 -top-8 h-32 w-32 rounded-full bg-white/15" />
        <span className="relative mb-auto self-start rounded-full bg-white/20 px-3 py-1 text-xs font-bold backdrop-blur-sm">
          {c.state === "upcoming" ? "به‌زودی" : c.state === "ended" ? "پایان‌یافته" : "در جریان"}
        </span>
        <h3 className="relative text-xl font-black leading-8">{c.title}</h3>
        {c.subtitle && <p className="relative line-clamp-1 text-sm opacity-90">{c.subtitle}</p>}
      </div>
      <div className="flex items-center justify-between gap-2 px-5 py-3 text-xs text-ink-500">
        {c.state === "upcoming" && c.starts_at ? <span>شروع: {faDate(c.starts_at)}</span>
          : c.ends_at && c.state === "live" ? <span className="flex items-center gap-1"><Icon name="clock" className="h-3.5 w-3.5" /> <Countdown to={c.ends_at} compact /></span>
            : <span>بدون محدودیت زمانی</span>}
        {c.coupon_code && <span className={`chip ${a.chip}`}><Icon name="tag" className="h-3.5 w-3.5" /> کد تخفیف دارد</span>}
      </div>
    </Link>
  );
}
