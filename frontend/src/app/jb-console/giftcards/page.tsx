"use client";
import { useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, Field, Loading, Modal, PageHeader, Pager, Panel, qs, useAction, useAdminData } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { CopyButton, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { faDate, faDateTime, faDigits, toLatinDigits, toman } from "@/lib/format";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { tehranParts } from "@/lib/jalali";

type Card = { id: number; hint: string; amount: string; expires_at: string | null; max_redemptions: number; redemptions_count: number; is_active: boolean; note: string | null; created_at: string };

export default function GiftCardsPage() {
  return <RequirePerm perm={["coupons.manage"]}><GiftCards /></RequirePerm>;
}

function GiftCards() {
  const [page, setPage] = useState(1);
  const { data, meta, error, loading, reload } = useAdminData<Card[]>(`/admin/giftcards${qs({ page })}`);
  const [create, setCreate] = useState(false);
  const [codes, setCodes] = useState<{ id: number; code: string }[] | null>(null);
  const [usage, setUsage] = useState<Card | null>(null);
  const { run, busy } = useAction();
  const { can } = useAdmin();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="گیفت کارت‌ها" subtitle="کد کامل فقط یک‌بار هنگام ساخت نمایش داده می‌شود و در پایگاه داده به‌صورت هش ذخیره می‌گردد."
        actions={can("finance.manage") ? <button className="btn-primary h-10" onClick={() => setCreate(true)}><Icon name="plus" className="h-4 w-4" />ساخت گیفت کارت</button> : undefined} />
      <Panel pad={false}>
        <DataTable rows={data || []} rowKey={(g) => g.id} empty="گیفت کارتی ساخته نشده است."
          cols={[
            { key: "h", label: "کد", render: (g) => <span className="ltr font-mono">{g.hint}</span> },
            { key: "a", label: "مبلغ", render: (g) => <b>{toman(g.amount)}</b> },
            { key: "r", label: "استفاده", render: (g) => <button className="text-brand-700 underline-offset-4 hover:underline" onClick={() => setUsage(g)}>{faDigits(g.redemptions_count)} / {faDigits(g.max_redemptions)}</button> },
            { key: "e", label: "انقضا", render: (g) => (g.expires_at ? <span className={new Date(g.expires_at) < new Date() ? "text-danger-600" : ""}>{faDate(g.expires_at)}</span> : "ندارد") },
            { key: "n", label: "یادداشت", render: (g) => <span className="text-xs text-ink-500">{g.note || "—"}</span> },
            { key: "c", label: "ساخت", render: (g) => <span className="text-xs text-ink-500">{faDate(g.created_at)}</span> },
            { key: "s", label: "وضعیت", render: (g) => (
              <button disabled={busy} onClick={async () => { if (await run(() => api(`/admin/giftcards/${g.id}/toggle`, { method: "POST" }), g.is_active ? "غیرفعال شد." : "فعال شد.")) reload(); }}
                className={`chip ${g.is_active ? "bg-brand-50 text-brand-700" : "bg-ink-100 text-ink-500"}`} title="تغییر وضعیت">{g.is_active ? "فعال" : "غیرفعال"}</button>
            ) },
          ]} />
        <Pager meta={meta} onPage={setPage} />
      </Panel>
      {create && <CreateDialog onClose={() => setCreate(false)} onDone={(c) => { setCreate(false); setCodes(c); reload(); }} />}
      {codes && <CodesDialog codes={codes} onClose={() => setCodes(null)} />}
      {usage && <UsageDialog card={usage} onClose={() => setUsage(null)} />}
    </>
  );
}

function CreateDialog({ onClose, onDone }: { onClose: () => void; onDone: (c: { id: number; code: string }[]) => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({ amount: "", count: "1", max_redemptions: "1", expires_at: "", note: "" });
  const amount = toLatinDigits(f.amount).replace(/[,٬]/g, "");
  const count = Number(toLatinDigits(f.count)) || 1;
  const save = async () => {
    const r = await run(() => api<{ cards: { id: number; code: string }[] }>("/admin/giftcards", { body: {
      amount, count, max_redemptions: Number(toLatinDigits(f.max_redemptions)) || 1, note: f.note || null,
      expires_at: f.expires_at ? `${f.expires_at}T23:59:59+03:30` : null,
    } }), "گیفت کارت‌ها ساخته شدند.");
    if (r) onDone(r.cards);
  };
  return (
    <Modal open onClose={onClose} title="ساخت گیفت کارت">
      <div className="grid gap-3">
        <Field label="مبلغ هر کارت (تومان) *"><input className="input ltr" inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="تعداد کارت" hint="حداکثر ۲۰۰"><input className="input ltr" inputMode="numeric" value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} /></Field>
          <Field label="دفعات استفاده هر کارت"><input className="input ltr" inputMode="numeric" value={f.max_redemptions} onChange={(e) => setF({ ...f, max_redemptions: e.target.value })} /></Field>
        </div>
        <Field label="تاریخ انقضا" hint="خالی = بدون انقضا"><JalaliDatePicker ariaLabel="تاریخ انقضا" placeholder="بدون انقضا" value={f.expires_at} min={tehranParts().date} onChange={(v) => setF({ ...f, expires_at: v })} /></Field>
        <Field label="یادداشت"><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={200} /></Field>
        {/^\d+$/.test(amount) && <p className="rounded-xl bg-sun-100/60 p-3 text-xs leading-6">ارزش کل: <b>{toman(String(BigInt(amount) * BigInt(count)))}</b> — این مبلغ پس از استفاده به کیف پول کاربران اضافه می‌شود و در دفتر کل ثبت می‌گردد.</p>}
      </div>
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy || !/^\d+$/.test(amount) || Number(amount) <= 0 || count < 1 || count > 200} onClick={save}>{busy ? <Spinner /> : "ساخت"}</button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}

function CodesDialog({ codes, onClose }: { codes: { id: number; code: string }[]; onClose: () => void }) {
  const [ack, setAck] = useState(false);
  const all = codes.map((c) => c.code).join("\n");
  const download = () => {
    const blob = new Blob(["\ufeff" + all + "\n"], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `giftcards-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <Modal open onClose={() => ack && onClose()} title="کدهای گیفت کارت">
      <p className="rounded-xl bg-danger-50 p-3 text-sm font-bold leading-7 text-danger-600">این کدها فقط همین یک‌بار نمایش داده می‌شوند. قبل از بستن، آن‌ها را کپی یا دانلود کرده و در جای امن نگه دارید.</p>
      <ul className="mt-3 max-h-72 space-y-1.5 overflow-y-auto">
        {codes.map((c) => <li key={c.id} className="flex items-center justify-between rounded-lg bg-ink-50 px-3 py-2"><span className="ltr font-mono font-bold">{c.code}</span><CopyButton text={c.code} /></li>)}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <CopyButton text={all} label="کپی همه" />
        <button className="btn-outline h-9 text-xs" onClick={download}><Icon name="download" className="h-4 w-4" />دانلود فایل</button>
      </div>
      <label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />کدها را ذخیره کردم.</label>
      <button className="btn-primary mt-3 w-full" disabled={!ack} onClick={onClose}>بستن</button>
    </Modal>
  );
}

function UsageDialog({ card, onClose }: { card: Card; onClose: () => void }) {
  const { data, error, loading } = useAdminData<{ user_id: number; phone: string; amount: string; at: string }[]>(`/admin/giftcards/${card.id}/redemptions`);
  const { href } = useAdmin();
  return (
    <Modal open onClose={onClose} title={`استفاده‌های ${card.hint}`}>
      {loading ? <div className="py-6 text-center"><Spinner /></div> : error ? <ErrorLine text={error} /> : !data?.length ? <p className="py-6 text-center text-sm text-ink-400">هنوز استفاده نشده است.</p> : (
        <ul className="divide-y divide-ink-100">
          {data.map((r, i) => (
            <li key={i} className="flex items-center justify-between py-2.5 text-sm">
              <a className="ltr font-bold text-brand-700" href={href(`/users/${r.user_id}`)}>{faDigits(r.phone)}</a>
              <span>{toman(r.amount)}</span><span className="text-xs text-ink-500">{faDateTime(r.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
