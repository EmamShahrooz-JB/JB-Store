"use client";
import { useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, Field, Loading, Modal, PageHeader, Panel, qs, useAction, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { CopyButton, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, toLatinDigits, toman } from "@/lib/format";

type Aff = { id: number; user_id: number; phone: string; code: string; commission_percent: string; status: "active" | "suspended"; clicks: number;
  stats: { orders: number; approved: string; paid: string; reversed: string; pending_payout: string; paid_out: string; available: string } };
type Payout = { id: number; affiliate_id: number; affiliate_code: string; phone: string; amount: string; iban: string; status: "requested" | "paid" | "rejected";
  note: string | null; created_at: string; processed_at: string | null };
const PAYOUT_FA: Record<string, [string, string]> = {
  requested: ["در انتظار بررسی", "bg-sun-100 text-sun-600"], paid: ["پرداخت‌شده", "bg-brand-50 text-brand-700"], rejected: ["ردشده", "bg-danger-50 text-danger-600"],
};

export default function AffiliatesPage() {
  return <RequirePerm perm={["affiliates.manage"]}><Affiliates /></RequirePerm>;
}

function Affiliates() {
  const [f, set] = useUrlFilters(["tab", "pstatus"] as const);
  const tab = f.tab || "payouts";
  return (
    <>
      <PageHeader title="همکاری در فروش" subtitle="همکاران، کمیسیون‌ها و درخواست‌های تسویه" />
      <div className="mb-4 flex gap-1 rounded-xl bg-ink-100 p-1 text-sm font-bold sm:w-fit">
        {[["payouts", "درخواست‌های تسویه"], ["affiliates", "همکاران"]].map(([k, l]) => (
          <button key={k} onClick={() => set({ tab: k })} className={`flex-1 whitespace-nowrap rounded-lg px-4 py-2 ${tab === k ? "bg-surface shadow-sm" : "text-ink-500"}`}>{l}</button>
        ))}
      </div>
      {tab === "payouts" ? <Payouts status={f.pstatus} setStatus={(v) => set({ pstatus: v })} /> : <AffList />}
    </>
  );
}

function Payouts({ status, setStatus }: { status: string; setStatus: (v: string) => void }) {
  const st = status || "requested";
  const { data, error, loading, reload } = useAdminData<Payout[]>(`/admin/affiliate-payouts${qs({ status: st === "all" ? "" : st })}`);
  const [sel, setSel] = useState<Payout | null>(null);
  const { can, href } = useAdmin();
  return (
    <Panel pad={false} title="درخواست‌های تسویه" actions={
      <select aria-label="فیلتر وضعیت" className="input h-9 w-auto text-xs" value={st} onChange={(e) => setStatus(e.target.value)}>
        <option value="requested">در انتظار بررسی</option><option value="paid">پرداخت‌شده</option><option value="rejected">ردشده</option><option value="all">همه</option>
      </select>}>
      {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : (
        <DataTable rows={data || []} rowKey={(p) => p.id} empty="درخواستی وجود ندارد."
          cols={[
            { key: "id", label: "#", render: (p) => faDigits(p.id) },
            { key: "a", label: "همکار", render: (p) => <div><span className="ltr font-mono text-xs">{p.affiliate_code}</span><div className="ltr text-xs text-ink-500">{faDigits(p.phone)}</div></div> },
            { key: "m", label: "مبلغ", render: (p) => <b>{toman(p.amount)}</b> },
            { key: "i", label: "شبا", render: (p) => <span className="flex items-center gap-1"><span className="ltr font-mono text-xs">{p.iban}</span><CopyButton text={p.iban} label="" /></span> },
            { key: "d", label: "تاریخ", render: (p) => <span className="text-xs text-ink-500">{faDateTime(p.created_at)}</span> },
            { key: "s", label: "وضعیت", render: (p) => <div><span className={`chip ${PAYOUT_FA[p.status][1]}`}>{PAYOUT_FA[p.status][0]}</span>{p.note && <div className="mt-1 max-w-48 truncate text-[11px] text-ink-400" title={p.note}>{p.note}</div>}</div> },
            { key: "x", label: "", render: (p) => p.status === "requested" && (can("finance.manage")
              ? <button className="btn-outline h-8 text-xs" onClick={() => setSel(p)}>بررسی</button>
              : <span className="text-[11px] text-ink-400">نیاز به دسترسی مالی</span>) },
          ]} />
      )}
      {sel && <Decide p={sel} onClose={() => setSel(null)} onDone={() => { setSel(null); reload(); }} userHref={href(`/users`)} />}
    </Panel>
  );
}

function Decide({ p, onClose, onDone }: { p: Payout; onClose: () => void; onDone: () => void; userHref: string }) {
  const { run, busy } = useAction();
  const [note, setNote] = useState("");
  const [confirmPaid, setConfirmPaid] = useState(false);
  const go = async (approve: boolean) => {
    if (await run(() => api(`/admin/affiliate-payouts/${p.id}`, { body: { approve, note: note.trim() || null } }), approve ? "تسویه ثبت شد." : "درخواست رد شد.")) onDone();
  };
  return (
    <Modal open onClose={onClose} title={`تسویه #${faDigits(p.id)}`}>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-xl bg-ink-50 p-3"><dt className="text-xs text-ink-500">مبلغ</dt><dd className="mt-1 text-lg font-black">{toman(p.amount)}</dd></div>
        <div className="rounded-xl bg-ink-50 p-3"><dt className="text-xs text-ink-500">همکار</dt><dd className="ltr mt-1 font-bold">{p.affiliate_code} · {faDigits(p.phone)}</dd></div>
        <div className="col-span-2 flex items-center justify-between rounded-xl bg-ink-50 p-3"><span className="ltr font-mono text-sm font-bold">{p.iban}</span><CopyButton text={p.iban} /></div>
      </dl>
      <p className="mt-3 text-xs leading-6 text-ink-500">ابتدا مبلغ را از حساب بانکی فروشگاه به شبای بالا واریز کنید، سپس «پرداخت شد» را بزنید. این اقدام در دفتر کل ثبت می‌شود و قابل بازگشت نیست.</p>
      <Field label="یادداشت (شماره پیگیری واریز یا دلیل رد)" className="mt-3"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Field>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmPaid} onChange={(e) => setConfirmPaid(e.target.checked)} />واریز بانکی را انجام داده‌ام.</label>
      <div className="mt-4 flex gap-2">
        <button className="btn-primary" disabled={busy || !confirmPaid} onClick={() => go(true)}>{busy ? <Spinner /> : "پرداخت شد"}</button>
        <button className="btn-danger" disabled={busy || note.trim().length < 3} title="برای رد، دلیل را در یادداشت بنویسید" onClick={() => go(false)}>رد درخواست</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}

function AffList() {
  const { data, error, loading, reload } = useAdminData<Aff[]>("/admin/affiliates");
  const [edit, setEdit] = useState<Aff | null>(null);
  const { href } = useAdmin();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <Panel pad={false}>
      <DataTable rows={data || []} rowKey={(a) => a.id} empty="هنوز همکاری ثبت‌نام نکرده است."
        cols={[
          { key: "c", label: "کد", render: (a) => <span className="ltr font-mono font-bold">{a.code}</span> },
          { key: "u", label: "کاربر", render: (a) => <a className="ltr text-brand-700" href={href(`/users/${a.user_id}`)}>{faDigits(a.phone)}</a> },
          { key: "p", label: "کمیسیون", render: (a) => `٪${faDigits(Number(a.commission_percent))}` },
          { key: "k", label: "کلیک / سفارش", render: (a) => `${faDigits(a.clicks)} / ${faDigits(a.stats.orders)}` },
          { key: "e", label: "کمیسیون تأییدشده", render: (a) => toman(String(Number(a.stats.approved) + Number(a.stats.paid))) },
          { key: "v", label: "قابل برداشت", render: (a) => <b>{toman(a.stats.available)}</b> },
          { key: "o", label: "تسویه‌شده", render: (a) => toman(a.stats.paid_out) },
          { key: "s", label: "وضعیت", render: (a) => <span className={`chip ${a.status === "active" ? "bg-brand-50 text-brand-700" : "bg-danger-50 text-danger-600"}`}>{a.status === "active" ? "فعال" : "تعلیق"}</span> },
          { key: "x", label: "", render: (a) => <button className="btn-ghost h-8 text-xs" onClick={() => setEdit(a)}>ویرایش</button> },
        ]} />
      {edit && <EditAff a={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
    </Panel>
  );
}

function EditAff({ a, onClose, onDone }: { a: Aff; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [pct, setPct] = useState(String(Number(a.commission_percent)));
  const [status, setStatus] = useState(a.status);
  const val = toLatinDigits(pct);
  const okPct = /^\d+(\.\d{1,2})?$/.test(val) && Number(val) <= 50;
  return (
    <Modal open onClose={onClose} title={`همکار ${a.code}`}>
      <Field label="درصد کمیسیون" hint="بین ۰ تا ۵۰؛ فقط روی سفارش‌های بعدی اعمال می‌شود."><input className="input ltr" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} /></Field>
      <Field label="وضعیت" className="mt-3">
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value as Aff["status"])}><option value="active">فعال</option><option value="suspended">تعلیق (کمیسیون جدید ثبت نمی‌شود)</option></select>
      </Field>
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy || !okPct} onClick={async () => { if (await run(() => api(`/admin/affiliates/${a.id}`, { method: "PUT", body: { commission_percent: val, status } }), "ذخیره شد.")) onDone(); }}>
          {busy ? <Spinner /> : "ذخیره"}
        </button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}
