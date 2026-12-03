"use client";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ErrorLine, ExportButtons, Kpi, Loading, PageHeader, Panel, qs, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { faDigits, groupDigits, toman } from "@/lib/format";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";

const REPORTS: [string, string, string][] = [
  ["payments", "پرداخت‌ها", "همه تراکنش‌های درگاه و کیف پول"],
  ["orders", "سفارش‌ها", "فهرست سفارش‌ها با مبالغ"],
  ["profit", "سود روزانه", "فروش، بهای تمام‌شده و سود سفارش‌های تکمیل‌شده"],
  ["refunds", "استردادها", "درخواست‌ها و استردادهای انجام‌شده"],
  ["topups", "شارژ کیف پول", "افزایش موجودی و تراکنش‌های دستی"],
  ["wallet_liabilities", "بدهی کیف پول", "موجودی کاربران (تعهد فروشگاه)"],
  ["payouts", "تسویه همکاران", "درخواست‌های برداشت کمیسیون"],
];
const RAW_COLS = new Set(["شناسه", "سفارش", "شماره", "کد پیگیری", "شبا"]);
const ACCOUNT_TONE: Record<string, "mint" | "sun" | "sky" | "bubble" | "brand"> = { asset: "sky", liability: "sun", revenue: "mint", expense: "bubble", equity: "brand" };
const ACCOUNT_FA: Record<string, string> = {
  "asset:gateway": "دارایی · درگاه‌های پرداخت", "asset:bank": "دارایی · بانک", "liability:wallet": "بدهی · کیف پول کاربران",
  "liability:orders_pending": "بدهی · سفارش‌های تحویل‌نشده", "liability:affiliate": "بدهی · کمیسیون همکاران", "revenue:sales": "درآمد · فروش",
  "revenue:refunds": "درآمد · استرداد (کاهنده)", "expense:giftcards": "هزینه · گیفت کارت", "expense:affiliate": "هزینه · کمیسیون همکاری",
  "equity:adjustments": "سرمایه · اصلاحات دستی",
};
// Report column headers that carry Toman amounts (formatted with grouping).
const MONEY_COLS = new Set(["مبلغ", "جمع", "تخفیف", "مبلغ نهایی", "فروش", "بهای تمام‌شده", "سود", "موجودی (بدهی فروشگاه)"]);

/** Date inputs are interpreted as whole days in Asia/Tehran (UTC+03:30, no DST since 2022). */
const dayStart = (d: string) => (d ? `${d}T00:00:00+03:30` : "");
const dayEnd = (d: string) => (d ? `${d}T23:59:59+03:30` : "");

export default function FinancePage() {
  return <RequirePerm perm={["finance.view"]}><Finance /></RequirePerm>;
}

function Finance() {
  const [f, set] = useUrlFilters(["kind", "start", "end"] as const);
  const kind = f.kind || "payments";
  const params = { start: dayStart(f.start), end: dayEnd(f.end) };
  const { data: ledger, error: lErr, reload: lReload } = useAdminData<{ accounts: { account: string; debit: string; credit: string; balance: string }[]; trial_balance: string }>("/admin/finance/ledger-summary");
  const { data: rep, error, loading, reload } = useAdminData<{ headers: string[]; rows: string[][]; total_rows: number }>(`/admin/finance/reports/${kind}${qs({ ...params, format: "json" })}`);
  const { href } = useAdmin();
  const balanced = ledger && Number(ledger.trial_balance) === 0;
  const meta = REPORTS.find((r) => r[0] === kind);

  return (
    <>
      <PageHeader title="گزارش‌های مالی" subtitle="همه مبالغ از دفتر کل و سفارش‌های ثبت‌شده در سرور محاسبه می‌شوند." />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="تراز آزمایشی دفتر کل" icon="shield" tone={ledger ? (balanced ? "brand" : "danger") : "ink"}
          value={ledger ? (balanced ? "متوازن ✓" : toman(ledger.trial_balance)) : "…"} hint={ledger && !balanced ? "مغایرت! فوراً بررسی شود." : "جمع بدهکار = جمع بستانکار"} />
        {(ledger?.accounts || []).filter((a) => ["liability:wallet", "liability:orders_pending", "revenue:sales"].includes(a.account)).slice(0, 3).map((a) => (
          <Kpi key={a.account} label={ACCOUNT_FA[a.account] || a.account} icon="coin" tone={ACCOUNT_TONE[a.account.split(":")[0]] || "brand"} value={toman(a.account.startsWith("asset") ? String(-Number(a.balance)) : a.balance)} />
        ))}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-4">
        <Panel title="گزارش‌ها" className="xl:col-span-1" pad={false}>
          <ul className="p-2">
            {REPORTS.map(([k, label, desc]) => (
              <li key={k}>
                <button onClick={() => set({ kind: k })} className={`w-full rounded-xl px-3 py-2.5 text-right transition ${kind === k ? "bg-inverse text-on-inverse" : "hover:bg-ink-50"}`}>
                  <div className="text-sm font-bold">{label}</div>
                  <div className={`text-[11px] ${kind === k ? "text-ink-300" : "text-ink-400"}`}>{desc}</div>
                </button>
              </li>
            ))}
          </ul>
          <div className="border-t border-ink-100 p-3 text-xs leading-6 text-ink-500">
            درخواست‌های تسویه همکاران در صفحه <a className="font-bold text-brand-700" href={href("/affiliates")}>همکاری در فروش</a> بررسی می‌شوند.
          </div>
        </Panel>

        <Panel className="xl:col-span-3" pad={false} title={meta?.[1]}
          actions={<div className="flex flex-wrap items-center gap-2">
            {kind !== "wallet_liabilities" && <>
              <span className="flex items-center gap-1 text-xs text-ink-500">از<JalaliDatePicker ariaLabel="از تاریخ" placeholder="ابتدا" className="h-9 w-40 text-xs" value={f.start} onChange={(v) => set({ start: v })} /></span>
              <span className="flex items-center gap-1 text-xs text-ink-500">تا<JalaliDatePicker ariaLabel="تا تاریخ" placeholder="امروز" className="h-9 w-40 text-xs" value={f.end} min={f.start || undefined} onChange={(v) => set({ end: v })} /></span>
            </>}
            <ExportButtons url={(fmt) => `/api/v1/admin/finance/reports/${kind}${qs({ ...params, format: fmt })}`} />
          </div>}>
          {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !rep ? <Loading /> : !rep?.rows.length ? (
            <p className="p-10 text-center text-sm text-ink-400">در این بازه داده‌ای وجود ندارد.</p>
          ) : (
            <>
              <div className="max-h-[560px] overflow-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="sticky top-0 bg-ink-50 text-xs text-ink-500">
                    <tr>{rep.headers.map((h) => <th key={h} className="whitespace-nowrap px-4 py-2.5 text-right font-semibold">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {rep.rows.map((r, i) => (
                      <tr key={i} className="hover:bg-ink-50/60">
                        {r.map((c, j) => {
                          // Identifiers (UUIDs, order numbers, IBAN, bank refs) stay Latin so they can be copied and searched.
                          const raw = RAW_COLS.has(rep.headers[j]);
                          const uuid = raw && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(c);
                          return <td key={j} title={uuid ? c : undefined} className={`whitespace-nowrap px-4 py-2 ${raw ? "ltr font-mono text-xs text-ink-600" : ""}`}>
                            {!c ? "—" : uuid ? `${c.slice(0, 8)}…` : raw ? c : MONEY_COLS.has(rep.headers[j]) && /^-?\d+(\.\d+)?$/.test(c) ? groupDigits(c) : faDigits(c)}
                          </td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-ink-100 px-4 py-2.5 text-xs text-ink-500">
                {faDigits(rep.total_rows)} ردیف{rep.total_rows > rep.rows.length && ` — فقط ${faDigits(rep.rows.length)} ردیف اول نمایش داده شده؛ برای همه ردیف‌ها خروجی Excel بگیرید`}
              </div>
            </>
          )}
        </Panel>
      </div>

      <Panel title="خلاصه دفتر کل (حساب‌ها)" className="mt-5" pad={false}>
        {lErr ? <div className="p-4"><ErrorLine text={lErr} onRetry={lReload} /></div> : !ledger ? <Loading /> : (
          <table className="w-full text-sm">
            <thead className="bg-ink-50 text-xs text-ink-500"><tr><th className="px-4 py-2.5 text-right">حساب</th><th className="px-4 text-right">بدهکار</th><th className="px-4 text-right">بستانکار</th><th className="px-4 text-right">مانده (بستانکار − بدهکار)</th></tr></thead>
            <tbody className="divide-y divide-ink-100">
              {ledger.accounts.map((a) => (
                <tr key={a.account}>
                  <td className="px-4 py-2.5"><b>{ACCOUNT_FA[a.account] || a.account}</b> <span className="ltr text-xs text-ink-400">{a.account}</span></td>
                  <td className="px-4">{toman(a.debit, false)}</td><td className="px-4">{toman(a.credit, false)}</td>
                  <td className={`px-4 font-bold ${Number(a.balance) < 0 ? "text-danger-600" : ""}`}><span className="ltr inline-block">{groupDigits(a.balance)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
