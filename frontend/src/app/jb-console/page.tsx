"use client";
import Link from "next/link";
import { useAdmin, RequirePerm } from "@/components/admin/AdminRoot";
import { AreaChart, BarList, ColumnChart, DonutChart, ErrorLine, Kpi, Loading, Panel, fillDays, useAction, useAdminData } from "@/components/admin/kit";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, groupDigits, toman } from "@/lib/format";
import { Icon } from "@/components/Icon";
import { useEffect, useState } from "react";

type Svc = { status: string; latency_ms?: number; last_seen_s?: number; queue?: { queued: number; failed: number }; error?: string };
type Dash = {
  // Money fields are omitted by the API for staff without finance.view (finance_visible=false).
  finance_visible: boolean;
  users_total: number; users_today: number; orders_total: number; orders_today: number; sales_today?: string; sales_month?: string;
  revenue_total?: string; profit_estimate?: string; orders_pending: number; orders_failed: number; payments_success?: number;
  wallet_liability?: string; tickets_open: number;
  providers: { code: string; name: string; active: boolean; ok: boolean | null; checked_at: string | null; balance: string | null; currency: string | null; error: string | null }[];
  charts: {
    daily: { date: string; orders: number; sales?: string; profit?: string }[];
    monthly: { month: string; label?: string; orders: number; sales: string }[];
    new_users: { date: string; count: number }[];
    top_products: { title: string; quantity: number; sales?: string }[];
    payment_methods: { method: string; count: number; amount: string }[];
  };
  system: { status: string; env: string; services: Record<string, Svc> & { features: Record<string, boolean>; system?: Record<string, number> } };
};

const SVC_FA: Record<string, string> = { database: "پایگاه داده", redis: "Redis", worker: "پردازشگر صف", telegram_bot: "ربات تلگرام", bale_bot: "ربات بله" };
const FEAT_FA: Record<string, string> = { zarinpal: "زرین‌پال", irmarket: "IRMarket", sms: "پیامک", ai: "هوش مصنوعی", email: "ایمیل", telegram: "تلگرام", bale: "بله" };
const METHOD_FA: Record<string, string> = { wallet: "کیف پول", zarinpal: "زرین‌پال" };

export default function DashboardPage() {
  return <RequirePerm perm={["dashboard.view"]}><Dashboard /></RequirePerm>;
}

function Dashboard() {
  const { href, can } = useAdmin();
  const { data: d, error, loading, reload } = useAdminData<Dash>("/admin/dashboard");
  const [range, setRange] = useState<7 | 30>(30);
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => { if (d) setAt(new Date().toISOString()); }, [d]);
  if (loading && !d) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  if (!d) return null;

  const fin = d.finance_visible !== false;
  const sales = fin
    ? fillDays(d.charts.daily, range, (r) => ({ value: r ? Number(r.sales ?? 0) : 0, sub: r ? Number(r.profit ?? 0) : 0 }))
    : fillDays(d.charts.daily, range, (r) => ({ value: r ? r.orders : 0 }));
  const users = fillDays(d.charts.new_users, range, (r) => ({ value: r ? r.count : 0 }));
  const s = d.system.services;
  const rangeToggle = (
    <div className="flex rounded-xl bg-ink-100/80 p-1 text-xs" role="group" aria-label="بازه نمودار">
      {([7, 30] as const).map((r) => (
        <button key={r} onClick={() => setRange(r)} aria-pressed={range === r}
          className={`rounded-lg px-3 py-1.5 font-bold transition ${range === r ? "bg-surface text-brand-700 shadow-sm" : "text-ink-500 hover:text-ink-800"}`}>{faDigits(r)} روز</button>
      ))}
    </div>
  );

  return (
    <>
      <Hero d={d} at={at} busy={loading} onReload={reload} />

      {d.system.status !== "ok" && <div className="mb-5"><ErrorLine text="برخی سرویس‌های اصلی در دسترس نیستند. بخش «وضعیت سیستم» را بررسی کنید." /></div>}

      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:gap-4 xl:grid-cols-4">
        {fin ? (
          <>
            <Kpi label="فروش امروز" value={toman(d.sales_today ?? "0")} hint={`${faDigits(d.orders_today)} سفارش امروز`} icon="coin" tone="brand" />
            <Kpi label="فروش این ماه" value={toman(d.sales_month ?? "0")} hint="سفارش‌های پرداخت‌شده" icon="chart" tone="sky" />
            <Kpi label="درآمد کل (تکمیل‌شده)" value={toman(d.revenue_total ?? "0")} hint={<>سود تخمینی: {toman(d.profit_estimate ?? "0")} · {faDigits(d.payments_success ?? 0)} پرداخت موفق</>} icon="wallet" tone="mint" />
            <Kpi label="بدهی کیف پول کاربران" value={toman(d.wallet_liability ?? "0")} hint="مجموع موجودی کیف پول‌ها" icon="wallet" tone="sun" />
          </>
        ) : (
          <>
            <Kpi label="سفارش امروز" value={faDigits(d.orders_today)} hint="ثبت‌شده از همه کانال‌ها" icon="orders" tone="brand" />
            <Kpi label="کل سفارش‌ها" value={faDigits(d.orders_total)} hint="از ابتدای راه‌اندازی" icon="orders" tone="sky" />
          </>
        )}
        <Kpi label="کاربران" value={faDigits(d.users_total)} hint={`${faDigits(d.users_today)} عضو جدید امروز`} icon="users" tone="bubble" href={can("users.view") ? href("/users") : undefined} />
        <Kpi label="سفارش در جریان" value={faDigits(d.orders_pending)} hint="پرداخت‌شده / در حال پردازش" icon="clock" tone="sun" href={can("orders.view") ? href("/orders?status=processing") : undefined} />
        <Kpi label="سفارش ناموفق" value={faDigits(d.orders_failed)} hint={d.orders_failed ? "نیازمند بررسی" : "موردی وجود ندارد"} icon="alert" tone={d.orders_failed ? "danger" : "ink"} href={can("orders.view") ? href("/orders?status=failed") : undefined} />
        <Kpi label="تیکت باز" value={faDigits(d.tickets_open)} hint="باز یا در انتظار پاسخ پشتیبانی" icon="ticket" tone="brand" href={can("tickets.manage") ? href("/tickets") : undefined} />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Panel className="xl:col-span-2" icon="chart" title={fin ? "فروش و سود روزانه" : "تعداد سفارش روزانه"} subtitle={`${faDigits(range)} روز اخیر به وقت تهران`} actions={rangeToggle}>
          <AreaChart points={sales} integer={!fin} axis={fin ? undefined : (v) => faDigits(Math.round(v))} format={(v) => (fin ? toman(Math.round(v)) : `${faDigits(v)} سفارش`)} subLabel={fin ? "سود" : undefined} />
          {fin && <div className="mt-3 flex gap-5 text-xs text-ink-500">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-5 rounded-full bg-gradient-to-l from-brand-400 to-royal-700" />فروش</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-sun-500" />سود تخمینی</span>
          </div>}
        </Panel>
        <Panel icon="users" title="کاربران جدید" subtitle={`${faDigits(users.reduce((a, p) => a + p.value, 0))} عضو در ${faDigits(range)} روز`}>
          <AreaChart points={users} height={252} integer format={(v) => `${faDigits(v)} کاربر`} axis={(v) => faDigits(Math.round(v))} />
        </Panel>
      </div>

      <div className={`mt-5 grid gap-5 ${fin ? "lg:grid-cols-2 xl:grid-cols-3" : "lg:grid-cols-1"}`}>
        <Panel icon="star" title="پرفروش‌ترین محصولات" subtitle="بر اساس سفارش‌های تکمیل‌شده">
          <BarList rows={d.charts.top_products.map((p) => ({ label: p.title, value: p.quantity, extra: p.sales ? <span className="text-ink-400">· {toman(p.sales)}</span> : undefined }))} format={(v) => `${faDigits(v)} عدد`} />
        </Panel>
        {fin && <>
          <Panel icon="payments" title="روش‌های پرداخت" subtitle="پرداخت‌های موفق">
            <DonutChart rows={d.charts.payment_methods.map((m) => ({ label: METHOD_FA[m.method] || m.method, value: Number(m.amount), extra: <span className="text-ink-400">· {faDigits(m.count)} تراکنش</span> }))}
              format={(v) => toman(v)} />
          </Panel>
          <Panel icon="calendar" title="فروش ماهانه" subtitle="شش ماه اخیر (تقویم شمسی)" className="lg:col-span-2 xl:col-span-1">
            <ColumnChart rows={d.charts.monthly.slice(-6).map((m) => ({ label: faDigits((m.label || m.month).split(" ")[0]), value: Number(m.sales), note: `${faDigits(m.orders)} سفارش` }))}
              format={(v) => toman(v)} />
          </Panel>
        </>}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel icon="server" title="وضعیت سیستم" actions={<span className={`chip ${d.system.status === "ok" ? "bg-mint-100 text-mint-600" : "bg-danger-50 text-danger-600"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${d.system.status === "ok" ? "bg-mint-500" : "bg-danger-500"}`} />{d.system.status === "ok" ? "سالم" : "اختلال"} · {d.system.env}</span>}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {Object.keys(SVC_FA).map((k) => {
              const v = s[k] as Svc | undefined;
              const st = v?.status || "unknown";
              const tone = st === "ok" ? "bg-mint-500 shadow-[0_0_0_4px_rgb(34_211_162/0.18)]" : st === "disabled" ? "bg-ink-300" : st === "stale" ? "bg-sun-500 shadow-[0_0_0_4px_rgb(255_176_46/0.2)]" : "bg-danger-500 shadow-[0_0_0_4px_rgb(255_90_126/0.2)]";
              return (
                <li key={k} className="flex items-center gap-3 rounded-xl bg-ink-50/70 px-3 py-2.5 text-sm ring-1 ring-ink-950/[0.04]">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${tone}`} />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-ink-800">{SVC_FA[k]}</div>
                    <div className="truncate text-[11px] text-ink-500">
                      {st === "disabled" ? "پیکربندی نشده" : st === "ok" ? "فعال" : st === "stale" ? "تأخیر در پاسخ" : st === "down" ? "قطع" : "نامشخص"}
                      {v?.latency_ms !== undefined && <> · <span className="ltr">{faDigits(v.latency_ms)}ms</span></>}
                      {v?.queue && ` · صف: ${faDigits(v.queue.queued)} / ناموفق: ${faDigits(v.queue.failed)}`}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {s.system && "cpu_load_1m" in s.system && (
            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
              <Meter label="بار CPU" value={(s.system.cpu_load_1m / Math.max(1, s.system.cpu_count)) * 100} text={faDigits(s.system.cpu_load_1m.toFixed(2))} />
              <Meter label="حافظه" value={s.system.mem_used_percent} text={`${faDigits(s.system.mem_used_percent)}٪`} />
              <Meter label="دیسک" value={s.system.disk_used_percent} text={`${faDigits(s.system.disk_used_percent)}٪ · ${faDigits(s.system.disk_free_gb)}GB آزاد`} />
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-1.5">
            {Object.entries(s.features).map(([k, on]) => (
              <span key={k} className={`chip ${on ? "bg-mint-100 text-mint-600" : "bg-ink-100 text-ink-500"}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-mint-500" : "bg-ink-300"}`} />{FEAT_FA[k] || k}: {on ? "فعال" : "غیرفعال"}
              </span>
            ))}
          </div>
        </Panel>
        <ProvidersPanel providers={d.providers} canManage={can("providers.manage")} onChanged={reload} />
      </div>

      {fin && can("ai.use", "finance.view") && <AiReportPanel enabled={!!s.features.ai} />}
    </>
  );
}

/** Greeting banner: what needs attention right now + permitted shortcuts. */
function Hero({ d, at, busy, onReload }: { d: Dash; at: string | null; busy: boolean; onReload: () => void }) {
  const { me, href, can } = useAdmin();
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Tehran" }).format(now));
  const greet = hour < 5 ? "شب بخیر" : hour < 12 ? "صبح بخیر" : hour < 17 ? "روز بخیر" : hour < 21 ? "عصر بخیر" : "شب بخیر";
  const name = me.full_name?.trim().split(/\s+/)[0] || me.role_names[me.roles[0]] || "مدیر";
  let dateText = "";
  try {
    dateText = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Tehran" }).format(now);
  } catch { /* old browsers */ }
  const todo = [
    can("orders.view") && d.orders_failed > 0 && { n: d.orders_failed, label: "سفارش ناموفق", to: href("/orders?status=failed"), tone: "bg-danger-500 text-white" },
    can("orders.view") && d.orders_pending > 0 && { n: d.orders_pending, label: "سفارش در جریان", to: href("/orders?status=processing"), tone: "bg-sun-500 text-night-950" },
    can("tickets.manage") && d.tickets_open > 0 && { n: d.tickets_open, label: "تیکت در انتظار", to: href("/tickets"), tone: "bg-brand-400 text-white" },
  ].filter(Boolean) as { n: number; label: string; to: string; tone: string }[];

  return (
    <section className="console-aside relative mb-6 overflow-hidden rounded-[1.5rem] p-6 text-white shadow-[0_24px_48px_-24px_rgb(18_13_43/0.7)] md:p-8">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(rgb(255_255_255)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255)_1px,transparent_1px)] [background-size:36px_36px] [mask-image:linear-gradient(to_left,#000,transparent_75%)]" />
      <div aria-hidden className="pointer-events-none absolute -left-20 -top-24 h-72 w-72 rounded-full bg-bubble-500/20 blur-3xl" />
      <div className="relative flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0">
          {dateText && <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-300"><Icon name="calendar" className="h-3.5 w-3.5" />{dateText}</div>}
          <h1 className="mt-2 text-2xl font-black tracking-tight md:text-[2rem]">{greet}، {name}</h1>
          <p className="mt-2 text-sm leading-7 text-ink-300">
            {todo.length ? "این موارد منتظر اقدام شما هستند:" : "همه‌چیز مرتب است؛ موردی در انتظار اقدام نیست."}
          </p>
          {todo.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {todo.map((t) => (
                <Link key={t.label} href={t.to} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold ring-1 ring-white/15 transition hover:bg-white/[0.16]">
                  <span className={`grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-black ${t.tone}`}>{faDigits(t.n)}</span>{t.label}
                  <Icon name="chevron" className="h-3.5 w-3.5 text-ink-300" />
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          <div className="flex flex-wrap gap-2">
            {can("products.manage") && <Link href={href("/products/new")} className="btn-primary h-10"><Icon name="plus" className="h-4 w-4" />محصول جدید</Link>}
            {can("finance.view") && <Link href={href("/finance")} className="btn h-10 bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/[0.16]"><Icon name="coin" className="h-4 w-4" />گزارش مالی</Link>}
            <button onClick={onReload} disabled={busy} className="btn h-10 w-10 bg-white/10 p-0 text-white ring-1 ring-white/15 hover:bg-white/[0.16]" aria-label="به‌روزرسانی آمار" title="به‌روزرسانی آمار">
              {busy ? <Spinner className="h-4 w-4" /> : <Icon name="refresh" className="h-4 w-4" />}
            </button>
          </div>
          {at && <div className="text-[11px] text-ink-400">آخرین به‌روزرسانی: {faDateTime(at)}</div>}
        </div>
      </div>
    </section>
  );
}

/** Read-only management summary generated by the AI module from the dashboard figures (never performs actions). */
function AiReportPanel({ enabled }: { enabled: boolean }) {
  const { run, busy } = useAction();
  const [report, setReport] = useState<{ text: string; at: string } | null>(null);
  const generate = async () => {
    const r = await run(() => api<{ report: string }>("/admin/ai/sales-report", { method: "POST" }));
    if (r) setReport({ text: r.report, at: new Date().toISOString() });
  };
  return (
    <Panel className="mt-5" icon="sparkle" title="گزارش مدیریتی هوش مصنوعی" subtitle="فقط تحلیلی؛ هیچ اقدامی به‌صورت خودکار انجام نمی‌شود"
      actions={<button className="btn-outline h-9 text-xs" disabled={!enabled || busy} onClick={generate}>
        <Icon name="sparkle" className="h-3.5 w-3.5" />{busy ? "در حال تحلیل…" : report ? "تحلیل دوباره" : "تهیه گزارش"}
      </button>}>
      {!enabled ? (
        <p className="text-sm leading-7 text-ink-500">ماژول هوش مصنوعی پیکربندی نشده است. برای فعال‌سازی، <span className="ltr font-mono text-xs">AI_PROVIDER</span> و <span className="ltr font-mono text-xs">AI_API_KEY</span> را در فایل .env سرور تنظیم کنید.</p>
      ) : report ? (
        <>
          <div className="whitespace-pre-line text-sm leading-8 text-ink-800">{report.text}</div>
          <p className="mt-3 text-[11px] text-ink-400">تهیه‌شده در {faDateTime(report.at)} بر اساس آمار داشبورد — صرفاً تحلیلی؛ هیچ اقدامی به‌صورت خودکار انجام نمی‌شود.</p>
        </>
      ) : (
        <p className="text-sm leading-7 text-ink-500">با زدن «تهیه گزارش»، خلاصه‌ای از روند فروش، محصولات پرفروش و نکات قابل توجه بر اساس آمار همین داشبورد تهیه می‌شود.</p>
      )}
    </Panel>
  );
}

function Meter({ label, value, text }: { label: string; value: number; text: string }) {
  const tone = value > 85 ? "bg-danger-solid" : value > 65 ? "bg-sun-500" : "bg-brand-500";
  return (
    <div className="rounded-xl bg-ink-50/70 p-3 ring-1 ring-ink-950/[0.04]">
      <div className="text-ink-500">{label}</div>
      <div className="my-2 h-1.5 rounded-full bg-ink-200"><div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${Math.min(100, value)}%` }} /></div>
      <div className="ltr font-bold text-ink-800">{text}</div>
    </div>
  );
}

function ProvidersPanel({ providers, canManage, onChanged }: { providers: Dash["providers"]; canManage: boolean; onChanged: () => void }) {
  const { href } = useAdmin();
  const { run, busy } = useAction();
  return (
    <Panel icon="network" title="تأمین‌کنندگان" actions={canManage && <Link href={href("/providers")} className="text-xs font-bold text-brand-700">مدیریت</Link>}>
      {!providers.length ? <p className="text-sm text-ink-400">تأمین‌کننده‌ای ثبت نشده است.</p> : (
        <ul className="space-y-3">
          {providers.map((p) => (
            <li key={p.code} className="rounded-xl bg-ink-50/70 p-3.5 ring-1 ring-ink-950/[0.04]">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold">{p.name} <span className="ltr text-xs font-normal text-ink-400">{p.code}</span></div>
                <span className={`chip ${!p.active ? "bg-ink-100 text-ink-500" : p.ok ? "bg-brand-50 text-brand-700" : p.ok === false ? "bg-danger-50 text-danger-600" : "bg-sun-100 text-sun-600"}`}>
                  {!p.active ? "غیرفعال" : p.ok ? "متصل" : p.ok === false ? "خطا" : "بررسی نشده"}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
                <span>موجودی: {p.balance !== null ? <b className="ltr text-ink-800">{groupDigits(p.balance)} {p.currency}</b> : "—"} · آخرین بررسی: {faDateTime(p.checked_at)}</span>
                {canManage && <button className="btn-ghost h-8 px-2 text-xs" disabled={busy}
                  onClick={async () => { if (await run(() => api(`/admin/providers/${p.code}/check`, { method: "POST" }), "بررسی انجام شد.")) onChanged(); }}>
                  <Icon name="refresh" className="h-3.5 w-3.5" />بررسی اتصال
                </button>}
              </div>
              {p.error && <div className="mt-2 rounded-lg bg-danger-50 p-2 text-xs text-danger-600">{p.error}</div>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
