"use client";
import { useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { AreaChart, BarList, DonutChart, ErrorLine, Kpi, Loading, PageHeader, Panel, Select, useAdminData } from "@/components/admin/kit";
import { faDayMonth, faDigits } from "@/lib/format";

type Daily = { day: string; signups: number; active_users: number; product_views: number; searches: number; cart_adds: number; orders: number; paid: number };
type Top = { id: number; title: string; slug: string | null; count: number };
type Report = {
  days: number; daily: Daily[];
  funnel: { product_views: number; cart_adds: number; orders: number; paid: number };
  kpis: { signups: number; active_users: number; abandoned_carts: number; buyers: number; repeat_buyers: number; searches: number; zero_searches: number; blog_views: number };
  channels: Record<string, number>; top_viewed: Top[]; top_carted: Top[]; top_searches: { q: string; count: number }[]; zero_result_searches: { q: string; count: number }[];
};
const CHANNEL_FA: Record<string, string> = { web: "وب‌سایت", telegram: "تلگرام", bale: "بله" };
const n = (v: number) => faDigits(v.toLocaleString("en"));
const rate = (a: number, b: number) => (b > 0 ? `${faDigits(((a / b) * 100).toFixed(1))}٪` : "—");

export default function BehaviorPage() {
  return <RequirePerm perm={["users.view"]}><Behavior /></RequirePerm>;
}

function Behavior() {
  const [days, setDays] = useState("30");
  const { data: r, error, loading, reload } = useAdminData<Report>(`/admin/analytics/behavior?days=${days}`);
  const { href } = useAdmin();
  const [metric, setMetric] = useState<keyof Omit<Daily, "day">>("product_views");
  if (loading && !r) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  if (!r) return null;
  const f = r.funnel;
  const steps: [string, number][] = [["بازدید محصول", f.product_views], ["افزودن به سبد", f.cart_adds], ["ثبت سفارش", f.orders], ["پرداخت موفق", f.paid]];
  const max = Math.max(1, ...steps.map((s) => s[1]));
  const METRICS: [keyof Omit<Daily, "day">, string][] = [["product_views", "بازدید محصول"], ["cart_adds", "افزودن به سبد"], ["searches", "جست‌وجو"], ["orders", "سفارش"], ["paid", "پرداخت موفق"], ["signups", "ثبت‌نام"], ["active_users", "کاربر فعال (ورود)"]];
  return (
    <>
      <PageHeader title="رفتار کاربران" subtitle="آمار تجمیعی و بی‌نام (بدون ذخیرهٔ رفتار تک‌تک کاربران): بازدیدها هر بازدیدکننده حداکثر یک بار در ساعت شمرده می‌شوند."
        actions={<Select label="بازه" value={days} onChange={setDays} options={[["7", "۷ روز اخیر"], ["30", "۳۰ روز اخیر"], ["90", "۹۰ روز اخیر"]]} />} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="ثبت‌نام جدید" value={n(r.kpis.signups)} icon="users" tone="brand" />
        <Kpi label="کاربران فعال (ورود)" value={n(r.kpis.active_users)} icon="login" tone="sky" />
        <Kpi label="سبدهای رهاشده" value={n(r.kpis.abandoned_carts)} hint="سبدهای دارای کالا که بیش از ۲۴ ساعت دست‌نخورده مانده‌اند" icon="cart" tone="sun" />
        <Kpi label="خریداران تکراری" value={`${n(r.kpis.repeat_buyers)} از ${n(r.kpis.buyers)}`} hint={`نرخ بازگشت ${rate(r.kpis.repeat_buyers, r.kpis.buyers)}`} icon="refresh" tone="mint" />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel title="روند روزانه" icon="chart" actions={<Select label="شاخص" value={metric} onChange={(v) => setMetric(v as typeof metric)} options={METRICS} />}>
          <AreaChart integer points={r.daily.map((d) => ({ label: faDayMonth(d.day), value: d[metric] }))} />
        </Panel>
        <Panel title="قیف خرید" icon="filter" subtitle="از بازدید تا پرداخت">
          <ol className="space-y-3">
            {steps.map(([label, v], i) => (
              <li key={label}>
                <div className="mb-1 flex justify-between text-sm"><span className="font-semibold">{label}</span><span className="text-ink-500">{n(v)}{i > 0 && <span className="mr-2 text-xs text-ink-400">({rate(v, steps[i - 1][1])} از مرحلهٔ قبل)</span>}</span></div>
                <div className="h-3 overflow-hidden rounded-full bg-ink-100"><div className="h-full rounded-full bg-gradient-to-l from-brand-400 to-royal-700" style={{ width: `${Math.max(2, (v / max) * 100)}%` }} /></div>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs leading-6 text-ink-400">نرخ تبدیل کل (بازدید → پرداخت): <b className="text-ink-700">{rate(f.paid, f.product_views)}</b></p>
        </Panel>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="پربازدیدترین محصولات" icon="eye">
          <BarList rows={r.top_viewed.map((t) => ({ label: t.title, value: t.count, extra: <a className="text-[11px] text-brand-700" href={href(`/products/${t.id}`)}>ویرایش</a> }))} />
        </Panel>
        <Panel title="بیشترین افزودن به سبد" icon="cart">
          <BarList rows={r.top_carted.map((t) => ({ label: t.title, value: t.count }))} />
        </Panel>
        <Panel title="جست‌وجوهای پرتکرار" icon="search" subtitle={`${n(r.kpis.searches)} جست‌وجو در این بازه`}>
          <BarList rows={r.top_searches.map((s) => ({ label: s.q, value: s.count }))} />
        </Panel>
        <Panel title="جست‌وجوهای بی‌نتیجه" icon="alert" subtitle="فرصت افزودن محصول یا مترادف جدید">
          <BarList rows={r.zero_result_searches.map((s) => ({ label: s.q, value: s.count }))} />
        </Panel>
        <Panel title="سفارش‌ها به تفکیک کانال" icon="layers">
          <DonutChart format={n} centerLabel="سفارش" rows={Object.entries(r.channels).map(([k, v]) => ({ label: CHANNEL_FA[k] || k, value: v }))} />
        </Panel>
        <Panel title="محتوا" icon="file">
          <div className="grid grid-cols-2 gap-3">
            <Kpi label="بازدید مقالات" value={n(r.kpis.blog_views)} icon="blog" tone="bubble" />
            <Kpi label="جست‌وجوی بی‌نتیجه" value={n(r.kpis.zero_searches)} hint={`${rate(r.kpis.zero_searches, r.kpis.searches)} از کل`} icon="search" tone="danger" />
          </div>
        </Panel>
      </div>
    </>
  );
}
