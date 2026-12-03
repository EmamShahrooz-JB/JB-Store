"use client";
import { ErrorBox, PageLoader } from "@/components/ui";
import { faDateTime, faDigits, percent, toman } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Tier = { code: string; name: string; min_points: number; multiplier: string };
type Loyalty = {
  points: number; lifetime_points: number; tier: Tier; next_tier: Tier | null; tiers: Tier[];
  rules: { enabled: boolean; points_per_10000_toman: number; point_value_toman: string; min_redeem_points: number; max_redeem_percent: string };
  history: { points: number; reason: string; description: string | null; created_at: string }[];
};
const TIER_STYLE: Record<string, string> = {
  normal: "from-night-700 to-night-500", silver: "from-slate-500 to-slate-300", gold: "from-sun-600 to-sun-500", vip: "from-royal-800 to-brand-500",
};

export default function ClubPage() {
  const { data: l, error, reload } = useApi<Loyalty>("/loyalty");
  if (error) return <ErrorBox text={error} onRetry={reload} />;
  if (!l) return <PageLoader />;
  const progress = l.next_tier ? Math.min(100, Math.round(((l.lifetime_points - l.tier.min_points) / (l.next_tier.min_points - l.tier.min_points)) * 100)) : 100;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black">باشگاه مشتریان</h1>
      <div className={`relative overflow-hidden rounded-[2rem] bg-gradient-to-br ${TIER_STYLE[l.tier.code] || TIER_STYLE.normal} p-6 text-white shadow-[var(--shadow-lift)] md:p-8`}>
        <svg viewBox="0 0 400 200" className="absolute inset-0 h-full w-full opacity-20" preserveAspectRatio="none" aria-hidden="true"><circle cx="30" cy="20" r="140" fill="white" /></svg>
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="text-sm opacity-80">سطح فعلی</div>
            <div className="mt-1 text-3xl font-black">{l.tier.name}</div>
            <div className="mt-4 text-sm opacity-90">ضریب امتیاز: {percent(l.tier.multiplier)}×</div>
          </div>
          <div className="text-left">
            <div className="text-sm opacity-80">امتیاز قابل استفاده</div>
            <div className="text-4xl font-black">{faDigits(l.points)}</div>
            <div className="text-xs opacity-80">معادل {toman(String(l.points * Number(l.rules.point_value_toman)))}</div>
          </div>
        </div>
        {l.next_tier && (
          <div className="relative mt-6">
            <div className="mb-2 flex justify-between text-xs opacity-90"><span>{faDigits(l.lifetime_points)} امتیاز کل</span><span>تا سطح {l.next_tier.name}: {faDigits(l.next_tier.min_points - l.lifetime_points)}</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-white/25"><div className="h-full rounded-full bg-surface" style={{ width: `${progress}%` }} /></div>
          </div>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {l.tiers.map((t) => (
          <div key={t.code} className={`card p-4 ${t.code === l.tier.code ? "ring-2 ring-brand-500" : ""}`}>
            <div className="font-bold">{t.name}</div>
            <div className="mt-1 text-xs text-ink-500">از {faDigits(t.min_points)} امتیاز</div>
            <div className="mt-2 text-xs text-ink-500">ضریب {percent(t.multiplier)}×</div>
          </div>
        ))}
      </div>
      <div className="card p-5 text-sm leading-8 text-ink-600">
        <h2 className="mb-2 font-bold text-ink-900">قوانین امتیاز</h2>
        <p>به ازای هر ۱۰٬۰۰۰ تومان خرید تکمیل‌شده، {faDigits(l.rules.points_per_10000_toman)} امتیاز (ضرب در ضریب سطح) دریافت می‌کنید.</p>
        <p>هر امتیاز معادل {toman(l.rules.point_value_toman)} است؛ حداقل {faDigits(l.rules.min_redeem_points)} امتیاز و تا {percent(l.rules.max_redeem_percent)}٪ مبلغ سفارش قابل استفاده است.</p>
      </div>
      <div className="card overflow-hidden">
        <h2 className="border-b border-ink-100 px-5 py-4 font-bold">تاریخچه امتیاز</h2>
        {l.history.length === 0 ? <p className="p-6 text-center text-sm text-ink-500">هنوز امتیازی کسب نکرده‌اید.</p> : (
          <ul className="divide-y divide-ink-100">
            {l.history.map((h, i) => (
              <li key={i} className="flex items-center justify-between px-5 py-3 text-sm">
                <div><div>{h.description || h.reason}</div><div className="text-xs text-ink-400">{faDateTime(h.created_at)}</div></div>
                <span className={`font-bold ${h.points >= 0 ? "text-brand-700" : "text-danger-600"}`}>{h.points >= 0 ? "+" : "−"}{faDigits(Math.abs(h.points))}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
