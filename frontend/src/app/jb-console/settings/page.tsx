"use client";
import { useEffect, useState } from "react";
import { RequirePerm } from "@/components/admin/AdminRoot";
import { ErrorLine, Field, Loading, PageHeader, Panel, Toggle, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, groupDigits, toLatinDigits } from "@/lib/format";

type Tier = { code: string; name: string; min_points: number; multiplier: string };
type Settings = {
  pricing: { default_profit_percent: string; global_fee_toman: string; tax_percent: string; rounding_step_toman: string };
  loyalty: { enabled: boolean; points_per_10000_toman: number; point_value_toman: string; min_redeem_points: number; max_redeem_percent: string; tiers: Tier[] };
  orders: { auto_refund_on_failure: boolean; max_fulfillment_attempts: number };
  affiliate: { enabled: boolean; default_commission_percent: string; min_payout_toman: string; cookie_days: number };
  wallet: { min_topup_toman: string; max_topup_toman: string };
  [k: string]: unknown;
};
type Rate = { currency: string; rate_toman: string; source: string; created_at: string };

const lat = (v: string) => toLatinDigits(String(v ?? "")).replace(/[,٬\s]/g, "");
const isNum = (v: string) => /^\d+(\.\d+)?$/.test(lat(v));

export default function SettingsPage() {
  return <RequirePerm perm={["settings.manage"]}><SettingsView /></RequirePerm>;
}

function SettingsView() {
  const { data, error, loading, reload } = useAdminData<Settings>("/admin/settings");
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorLine text={error || "خطا"} onRetry={reload} />;
  return (
    <>
      <PageHeader title="تنظیمات" subtitle="هر تغییر با مقدار قبلی و بعدی در لاگ ممیزی ثبت می‌شود. محتوای فروشگاه (بنر، صفحات) در بخش «محتوا» است." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Rates />
        <Section k="pricing" title="قیمت‌گذاری" initial={data.pricing} onSaved={reload}
          fields={[["default_profit_percent", "درصد سود پیش‌فرض", "برای محصولاتی که درصد سود ندارند"], ["global_fee_toman", "کارمزد ثابت سراسری (تومان)", "به همه قیمت‌های محاسبه‌ای اضافه می‌شود"],
            ["tax_percent", "درصد مالیات/عوارض", "روی قیمت محاسبه‌ای اعمال می‌شود"], ["rounding_step_toman", "گام گرد کردن (تومان)", "قیمت‌ها به بالا گرد می‌شوند؛ مثلاً ۱۰۰۰"]]} />
        <Section k="wallet" title="کیف پول" initial={data.wallet} onSaved={reload}
          fields={[["min_topup_toman", "حداقل شارژ (تومان)"], ["max_topup_toman", "حداکثر شارژ (تومان)"]]} />
        <Section k="orders" title="سفارش‌ها" initial={data.orders} onSaved={reload}
          fields={[["max_fulfillment_attempts", "حداکثر تلاش ارسال به تأمین‌کننده", "پس از آن سفارش «ناموفق» می‌شود", "int"]]}
          toggles={[["auto_refund_on_failure", "استرداد خودکار به کیف پول در صورت شکست نهایی سفارش"]]} />
        <Section k="affiliate" title="همکاری در فروش" initial={data.affiliate} onSaved={reload}
          fields={[["default_commission_percent", "درصد کمیسیون پیش‌فرض"], ["min_payout_toman", "حداقل مبلغ تسویه (تومان)"], ["cookie_days", "اعتبار لینک ارجاع (روز)", undefined, "int"]]}
          toggles={[["enabled", "برنامه همکاری فعال است"]]} />
        <Loyalty initial={data.loyalty} onSaved={reload} />
        <SmsPanel />
      </div>
    </>
  );
}

type FieldDef = [key: string, label: string, hint?: string, kind?: "int"];
function Section({ k, title, initial, fields, toggles = [], onSaved }: {
  k: string; title: string; initial: Record<string, unknown>; fields: FieldDef[]; toggles?: [string, string][]; onSaved: () => void;
}) {
  const [v, setV] = useState<Record<string, unknown>>(initial);
  useEffect(() => setV(initial), [initial]);
  const { run, busy } = useAction();
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const valid = fields.every(([key, , , kind]) => (kind === "int" ? /^\d+$/.test(lat(String(v[key]))) : isNum(String(v[key]))));
  const save = async () => {
    const out: Record<string, unknown> = { ...v };
    fields.forEach(([key, , , kind]) => { out[key] = kind === "int" ? Number(lat(String(v[key]))) : lat(String(v[key])); });
    if (await run(() => api(`/admin/settings/${k}`, { method: "PUT", body: { value: out } }), `تنظیمات «${title}» ذخیره شد.`)) onSaved();
  };
  return (
    <Panel title={title} actions={<button className="btn-primary h-9 text-xs" disabled={busy || !dirty || !valid} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : "ذخیره"}</button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(([key, label, hint]) => (
          <Field key={key} label={label} hint={hint}>
            <input className={`input ltr ${isNum(String(v[key])) ? "" : "border-danger-600"}`} inputMode="decimal" value={String(v[key] ?? "")} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
          </Field>
        ))}
      </div>
      {toggles.length > 0 && <div className="mt-4 space-y-2">{toggles.map(([key, label]) => <Toggle key={key} checked={!!v[key]} onChange={(x) => setV({ ...v, [key]: x })} label={label} />)}</div>}
    </Panel>
  );
}

function Loyalty({ initial, onSaved }: { initial: Settings["loyalty"]; onSaved: () => void }) {
  const [v, setV] = useState(initial);
  useEffect(() => setV(initial), [initial]);
  const { run, busy } = useAction();
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const tiersOk = v.tiers.length > 0 && v.tiers.every((t) => t.code && t.name && /^\d+$/.test(lat(String(t.min_points))) && isNum(t.multiplier)) && Number(lat(String(v.tiers[0].min_points))) === 0;
  const valid = tiersOk && [v.points_per_10000_toman, v.min_redeem_points].every((x) => /^\d+$/.test(lat(String(x)))) && isNum(v.point_value_toman) && isNum(v.max_redeem_percent);
  const save = async () => {
    const out = {
      ...v, points_per_10000_toman: Number(lat(String(v.points_per_10000_toman))), min_redeem_points: Number(lat(String(v.min_redeem_points))),
      point_value_toman: lat(v.point_value_toman), max_redeem_percent: lat(v.max_redeem_percent),
      tiers: [...v.tiers].map((t) => ({ ...t, min_points: Number(lat(String(t.min_points))), multiplier: lat(t.multiplier) })).sort((a, b) => a.min_points - b.min_points),
    };
    if (await run(() => api("/admin/settings/loyalty", { method: "PUT", body: { value: out } }), "تنظیمات باشگاه مشتریان ذخیره شد.")) onSaved();
  };
  const num = (key: keyof Settings["loyalty"], label: string, hint?: string) => (
    <Field label={label} hint={hint}><input className="input ltr" inputMode="decimal" value={String(v[key] ?? "")} onChange={(e) => setV({ ...v, [key]: e.target.value })} /></Field>
  );
  return (
    <Panel title="باشگاه مشتریان" className="xl:col-span-2" actions={<button className="btn-primary h-9 text-xs" disabled={busy || !dirty || !valid} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : "ذخیره"}</button>}>
      <Toggle checked={v.enabled} onChange={(x) => setV({ ...v, enabled: x })} label="باشگاه مشتریان فعال است" />
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {num("points_per_10000_toman", "امتیاز به ازای هر ۱۰٬۰۰۰ تومان")}
        {num("point_value_toman", "ارزش هر امتیاز (تومان)")}
        {num("min_redeem_points", "حداقل امتیاز برای استفاده")}
        {num("max_redeem_percent", "سقف استفاده از امتیاز (٪ سفارش)")}
      </div>
      <div className="mt-5 text-sm font-bold">سطوح</div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="text-xs text-ink-500"><tr><th className="py-2 text-right">کد</th><th className="text-right">نام</th><th className="text-right">حداقل امتیاز کل</th><th className="text-right">ضریب امتیاز</th></tr></thead>
          <tbody>
            {v.tiers.map((t, i) => {
              const set = (patch: Partial<Tier>) => setV({ ...v, tiers: v.tiers.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <tr key={t.code}>
                  <td className="py-1.5 pl-2"><span className="ltr font-mono text-xs">{t.code}</span></td>
                  <td className="pl-2"><input aria-label={`نام سطح ${t.code}`} className="input h-9" value={t.name} onChange={(e) => set({ name: e.target.value })} /></td>
                  <td className="pl-2"><input aria-label={`حداقل امتیاز سطح ${t.code}`} className="input ltr h-9" disabled={i === 0} value={String(t.min_points)} onChange={(e) => set({ min_points: e.target.value as unknown as number })} /></td>
                  <td><input aria-label={`ضریب امتیاز سطح ${t.code}`} className="input ltr h-9" value={t.multiplier} onChange={(e) => set({ multiplier: e.target.value })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!tiersOk && <p className="mt-2 text-xs text-danger-600">مقادیر سطوح نامعتبر است (سطح اول باید از ۰ شروع شود).</p>}
    </Panel>
  );
}

function Rates() {
  const { data, error, loading, reload } = useAdminData<Rate[]>("/admin/exchange-rates");
  const { run, busy } = useAction();
  const [cur, setCur] = useState("USD");
  const [rate, setRate] = useState("");
  const latest = new Map<string, Rate>();
  (data || []).forEach((r) => { if (!latest.has(r.currency)) latest.set(r.currency, r); });
  const val = lat(rate);
  const prev = latest.get(cur);
  const jump = prev && isNum(val) ? Math.abs(Number(val) / Number(prev.rate_toman) - 1) : 0;
  const save = async () => {
    if (await run(() => api("/admin/exchange-rates", { body: { currency: cur, rate_toman: val } }), `نرخ ${cur} ثبت شد. قیمت‌ها از همین لحظه بر اساس نرخ جدید محاسبه می‌شوند.`)) { setRate(""); reload(); }
  };
  return (
    <Panel title="نرخ ارز" className="xl:row-span-2">
      {error ? <ErrorLine text={error} onRetry={reload} /> : loading && !data ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[...latest.values()].map((r) => (
              <button key={r.currency} onClick={() => setCur(r.currency)} className={`rounded-xl border-2 p-3 text-right ${cur === r.currency ? "border-brand-500 bg-brand-50" : "border-ink-100"}`}>
                <div className="ltr text-xs font-bold text-ink-500">{r.currency}</div>
                <div className="mt-1 text-lg font-black">{groupDigits(r.rate_toman)}</div>
                <div className="text-[11px] text-ink-500">{r.source === "manual" ? "دستی" : r.source} · {faDateTime(r.created_at)}</div>
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <Field label="ارز"><input className="input ltr w-24 uppercase" value={cur} onChange={(e) => setCur(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5))} /></Field>
            <Field label="نرخ (تومان)" className="flex-1"><input className="input ltr" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder={prev ? prev.rate_toman : ""} /></Field>
            <button className="btn-primary h-11" disabled={busy || !isNum(val) || Number(val) <= 0 || cur.length < 3} onClick={save}>{busy ? <Spinner /> : "ثبت نرخ"}</button>
          </div>
          {jump > 0.15 && <p className="mt-2 rounded-xl bg-sun-100/70 p-2.5 text-xs font-bold text-ink-700"><Icon name="alert" className="ml-1 inline h-4 w-4" />تغییر {faDigits(Math.round(jump * 100))}٪ نسبت به نرخ فعلی — از صحت عدد مطمئن شوید.</p>}
          <p className="mt-3 text-xs leading-6 text-ink-500">نرخ هر سفارش در لحظه ثبت در خود سفارش ذخیره می‌شود؛ تغییر نرخ روی سفارش‌های قبلی اثری ندارد.</p>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-xs font-bold text-ink-500">تاریخچه نرخ‌ها ({faDigits(data?.length || 0)})</summary>
            <ul className="mt-2 max-h-56 divide-y divide-ink-100 overflow-y-auto text-xs">
              {(data || []).map((r, i) => <li key={i} className="flex justify-between py-1.5"><span className="ltr">{r.currency}</span><b>{groupDigits(r.rate_toman)}</b><span className="text-ink-400">{r.source} · {faDateTime(r.created_at)}</span></li>)}
            </ul>
          </details>
        </>
      )}
    </Panel>
  );
}

type SmsStatus = {
  provider: string | null; enabled: boolean; problems: string[]; mode: string | null; username?: string;
  credit: string | null; credit_error: string | null;
  notifications: { enabled: boolean; requested: boolean; events: string[]; via: string | null };
};
type SmsTest = { status: "sent" | "failed" | "uncertain"; phone: string; message_id?: string; code?: string; message?: string };

const SMS_PROBLEM_FA: Record<string, string> = {
  provider_not_set: "SMS_PROVIDER تنظیم نشده است (برای ملی پیامک: melipayamak)",
  unsupported_provider: "مقدار SMS_PROVIDER پشتیبانی نمی‌شود",
  MELIPAYAMAK_USERNAME: "نام کاربری پنل ملی پیامک (MELIPAYAMAK_USERNAME)",
  MELIPAYAMAK_API_KEY: "APIKey پنل — توسعه‌دهندگان ← تنظیمات وب‌سرویس (MELIPAYAMAK_API_KEY)",
  MELIPAYAMAK_OTP_BODY_ID: "کد الگوی تأییدشده OTP با متغیر {0} (MELIPAYAMAK_OTP_BODY_ID)",
  MELIPAYAMAK_CONSOLE_TOKEN: "توکن کنسول ملی پیامک (MELIPAYAMAK_CONSOLE_TOKEN)",
  MELIPAYAMAK_MODE: "MELIPAYAMAK_MODE باید rest یا console باشد",
  MELIPAYAMAK_NOTIFY_BODY_ID: "کد الگوی اعلان نامعتبر است (MELIPAYAMAK_NOTIFY_BODY_ID)",
  SMS_API_KEY: "کلید کاوه‌نگار (SMS_API_KEY)",
};

function SmsPanel() {
  const { data, error, loading, reload } = useAdminData<SmsStatus>("/admin/system/sms");
  const { run, busy } = useAction();
  const [phone, setPhone] = useState("");
  const [result, setResult] = useState<SmsTest | null>(null);
  const test = async () => {
    setResult(null);
    const r = await run(() => api<SmsTest>("/admin/system/sms/test", { body: { phone: toLatinDigits(phone) } }));
    if (r) { setResult(r); reload(); }
  };
  const provName = data?.provider === "melipayamak" ? "ملی پیامک" : data?.provider === "kavenegar" ? "کاوه‌نگار" : "—";
  return (
    <Panel title="پیامک و ورود با کد یکبارمصرف" actions={<button className="text-xs font-bold text-brand-600" onClick={reload}>بروزرسانی</button>}>
      {error ? <ErrorLine text={error} onRetry={reload} /> : loading && !data ? <Loading /> : data && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-ink-100 p-3"><div className="text-xs text-ink-500">سرویس‌دهنده</div><div className="mt-1 font-black">{provName}</div>{data.mode && <div className="ltr text-[11px] text-ink-400">mode: {data.mode}{data.username ? ` · ${data.username}` : ""}</div>}</div>
            <div className="rounded-xl border border-ink-100 p-3"><div className="text-xs text-ink-500">وضعیت ارسال OTP</div><div className={`mt-1 font-black ${data.enabled ? "text-mint-600" : "text-danger-600"}`}>{data.enabled ? "فعال" : "غیرفعال"}</div></div>
            <div className="rounded-xl border border-ink-100 p-3"><div className="text-xs text-ink-500">اعتبار پنل</div><div className="mt-1 font-black">{data.credit != null ? groupDigits(data.credit) : "—"}</div>{data.credit_error && <div className="text-[11px] leading-5 text-danger-600">{data.credit_error}</div>}</div>
          </div>
          {!data.enabled && (
            <div className="mt-4 rounded-xl bg-sun-100/70 p-3 text-xs leading-6 text-ink-700">
              <b>برای فعال‌سازی، این مقادیر را در فایل .env سرور تنظیم و API را راه‌اندازی مجدد کنید:</b>
              <ul className="mt-1 list-disc pr-5">{data.problems.map((p) => <li key={p}>{SMS_PROBLEM_FA[p] || p}</li>)}</ul>
              <p className="mt-1">تا آن زمان ورود فقط از طریق ربات تلگرام/بله (شماره تأییدشده) ممکن است.</p>
            </div>
          )}
          <p className="mt-3 text-xs leading-6 text-ink-500">
            اعلان پیامکی: {data.notifications.enabled ? <>فعال ({data.notifications.via === "pattern" ? "با الگو" : "با خط اختصاصی"}) برای رویدادهای <span className="ltr">{data.notifications.events.join("، ")}</span></> : data.notifications.requested ? "درخواست شده اما الگو/خط ارسال تنظیم نشده است" : "غیرفعال (SMS_NOTIFICATIONS_ENABLED)"}
          </p>
          {data.enabled && (
            <div className="mt-4 flex flex-wrap items-end gap-2">
              <Field label="ارسال آزمایشی به شماره" hint="یک کد تصادفی با الگوی OTP ارسال می‌شود (هزینه یک پیامک؛ ثبت در لاگ ممیزی)." className="flex-1">
                <input className="input ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xxxxxxxxx" />
              </Field>
              <button className="btn-primary h-11" disabled={busy || !/^09\d{9}$/.test(toLatinDigits(phone))} onClick={test}>{busy ? <Spinner /> : "ارسال آزمایشی"}</button>
            </div>
          )}
          {result && (
            <p className={`mt-3 rounded-xl p-2.5 text-xs font-bold leading-6 ${result.status === "sent" ? "bg-mint-100 text-mint-600" : result.status === "uncertain" ? "bg-sun-100/70 text-ink-700" : "bg-danger-50 text-danger-600"}`}>
              {result.status === "sent" ? <>ارسال شد به {faDigits(result.phone)} — شناسه پیگیری: <span className="ltr">{result.message_id}</span></> : result.message}
              {result.code && <span className="ltr mr-1 opacity-70">({result.code})</span>}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}
