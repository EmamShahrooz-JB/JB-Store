"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { ConfirmAction, ErrorLine, Field, Kpi, Loading, Modal, Money, PageHeader, Panel, newRequestId, useAction, useAdminData } from "@/components/admin/kit";
import { USER_STATUS_FA } from "@/components/admin/labels";
import { Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { faDate, faDateTime, faDigits, toLatinDigits, toman } from "@/lib/format";

type Detail = {
  id: number; phone: string | null; full_name: string | null; email: string | null; email_verified: boolean; email_verified_at: string | null; is_staff: boolean; totp_enabled: boolean; status: string; created_at: string;
  roles: string[]; permissions: string[]; blocked_reason: string | null; last_login_at: string | null;
  identities: { platform: string; username: string | null; phone_verified: boolean }[];
  wallet: { balance: string; is_frozen: boolean }; loyalty: { points: number; lifetime_points: number; tier: string; tier_name?: string | null };
  orders: { number: string; status: string; status_label: string; total: string; created_at: string }[];
  transactions: { id: string; type: string; type_label: string; direction: string; amount: string; balance_after: string; description: string | null; created_at: string }[];
  stats: { completed_orders: number; total_spent: string };
};
type Role = { code: string; name: string; permissions: string[] };

export default function UserDetailPage() {
  return <RequirePerm perm={["users.view"]}><UserDetail /></RequirePerm>;
}

function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const { href, can, me } = useAdmin();
  const { data: u, error, loading, reload } = useAdminData<Detail>(`/admin/users/${id}`);
  const { run, busy } = useAction();
  const [dlg, setDlg] = useState<null | "block" | "unblock" | "wallet" | "points" | "roles" | "mfa">(null);
  const close = () => setDlg(null);
  const after = async (p: Promise<unknown>) => { if (await p) { close(); reload(); } };

  if (loading && !u) return <Loading />;
  if (error) return <ErrorLine text={error} onRetry={reload} />;
  if (!u) return null;
  const self = u.id === me.id;

  return (
    <>
      <PageHeader back={href("/users")} title={u.full_name || (u.phone ? faDigits(u.phone) : `کاربر #${faDigits(u.id)}`)}
        subtitle={<span className="flex flex-wrap items-center gap-2">
          <span className="ltr">{faDigits(u.phone || "")}</span>
          <StatusBadge status={u.status === "active" ? "succeeded" : "failed"} label={USER_STATUS_FA[u.status] || u.status} />
          {u.is_staff && <span className="chip bg-inverse text-on-inverse">کارمند{u.totp_enabled ? " · 2FA فعال" : " · 2FA غیرفعال"}</span>}
        </span>}
        actions={<>
          {can("finance.manage") && <button className="btn-outline h-10" onClick={() => setDlg("wallet")}>اصلاح کیف پول</button>}
          {can("coupons.manage") && <button className="btn-outline h-10" onClick={() => setDlg("points")}>امتیاز وفاداری</button>}
          {can("roles.manage") && <button className="btn-outline h-10" onClick={() => setDlg("roles")}>نقش‌ها</button>}
          {can("roles.manage") && u.is_staff && u.totp_enabled && !self && <button className="btn-outline h-10" onClick={() => setDlg("mfa")}>بازنشانی 2FA</button>}
          {can("users.manage") && !self && (u.status === "blocked"
            ? <button className="btn-primary h-10" onClick={() => setDlg("unblock")}>رفع مسدودیت</button>
            : <button className="btn-danger h-10" onClick={() => setDlg("block")}>مسدودسازی</button>)}
        </>} />

      {u.status === "blocked" && u.blocked_reason && <div className="mb-5"><ErrorLine text={`دلیل مسدودی: ${u.blocked_reason}`} /></div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="موجودی کیف پول" value={toman(u.wallet.balance)} hint={u.wallet.is_frozen ? "مسدود" : "فعال"} icon="wallet" tone="brand" />
        <Kpi label="خرید تکمیل‌شده" value={toman(u.stats.total_spent)} hint={`${faDigits(u.stats.completed_orders)} سفارش`} icon="cart" />
        <Kpi label="امتیاز وفاداری" value={faDigits(u.loyalty.points)} hint={`سطح: ${u.loyalty.tier_name || u.loyalty.tier} · کل: ${faDigits(u.loyalty.lifetime_points)}`} icon="star" tone="sun" />
        <Kpi label="آخرین ورود" value={<span className="text-base">{faDateTime(u.last_login_at)}</span>} hint={`عضویت: ${faDate(u.created_at)}`} icon="clock" />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Panel title="سفارش‌های اخیر" className="xl:col-span-2" pad={false}>
          {!u.orders.length ? <p className="p-5 text-sm text-ink-400">سفارشی ندارد.</p> : (
            <ul className="divide-y divide-ink-100 text-sm">
              {u.orders.map((o) => (
                <li key={o.number} className="flex items-center justify-between gap-2 px-5 py-3">
                  <Link href={href(`/orders/${o.number}`)} className="ltr font-bold text-brand-700 hover:underline">{o.number}</Link>
                  <span className="text-xs text-ink-400">{faDateTime(o.created_at)}</span>
                  <StatusBadge status={o.status} label={o.status_label} />
                  <Money v={o.total} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="اطلاعات حساب">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink-500">ایمیل</dt><dd className="ltr">{u.email || "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">تأیید ایمیل</dt><dd>{u.email_verified ? `تأییدشده — ${faDateTime(u.email_verified_at)}` : "تأیید نشده"}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">نقش‌ها</dt><dd>{u.roles.join("، ") || "مشتری"}</dd></div>
            {u.identities.map((i) => (
              <div key={i.platform} className="flex justify-between"><dt className="text-ink-500">{i.platform === "telegram" ? "تلگرام" : i.platform === "bale" ? "بله" : i.platform}</dt>
                <dd className="ltr">{i.username ? "@" + i.username : "متصل"}</dd></div>
            ))}
          </dl>
        </Panel>
      </div>

      <Panel title="تراکنش‌های کیف پول (۵۰ مورد اخیر)" className="mt-5" pad={false}>
        {!u.transactions.length ? <p className="p-5 text-sm text-ink-400">تراکنشی ندارد.</p> : (
          <ul className="divide-y divide-ink-100 text-sm">
            {u.transactions.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div><b>{t.type_label}</b> <span className="text-xs text-ink-400">{faDateTime(t.created_at)}</span>
                  {t.description && <div className="text-xs text-ink-500">{t.description}</div>}</div>
                <div className="text-left">
                  <div className={`ltr font-bold ${t.direction === "credit" ? "text-brand-700" : "text-danger-600"}`}>{t.direction === "credit" ? "+" : "−"}{toman(t.amount, false)}</div>
                  <div className="text-xs text-ink-400">مانده: {toman(t.balance_after, false)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <ConfirmAction open={dlg === "block"} onClose={close} busy={busy} reason danger title="مسدودسازی کاربر"
        text="همه نشست‌های فعال کاربر (وب و ربات‌ها) فوراً باطل می‌شود و امکان ورود و خرید نخواهد داشت. اطلاعات و سوابق مالی حذف نمی‌شود."
        confirmLabel="مسدود کن" onConfirm={(reason) => after(run(() => api(`/admin/users/${u.id}/block`, { body: { reason } }), "کاربر مسدود شد."))} />
      <ConfirmAction open={dlg === "unblock"} onClose={close} busy={busy} title="رفع مسدودیت" confirmLabel="رفع مسدودیت"
        onConfirm={() => after(run(() => api(`/admin/users/${u.id}/unblock`, { method: "POST" }), "مسدودیت برداشته شد."))} />
      <ConfirmAction open={dlg === "mfa"} onClose={close} busy={busy} reason danger title="بازنشانی ورود دومرحله‌ای"
        text="کد TOTP این کارمند پاک و همه نشست‌هایش باطل می‌شود؛ در ورود بعدی باید دوباره اپلیکیشن احراز هویت را فعال کند. فقط وقتی هویت او را (مثلاً تلفنی) تأیید کرده‌اید انجام دهید."
        confirmLabel="بازنشانی" onConfirm={(reason) => after(run(() => api(`/admin/users/${u.id}/mfa-reset`, { body: { reason } }), "ورود دومرحله‌ای بازنشانی شد."))} />
      {dlg === "wallet" && <WalletDialog userId={u.id} balance={u.wallet.balance} onClose={close} onDone={() => { close(); reload(); }} />}
      {dlg === "points" && <PointsDialog userId={u.id} onClose={close} onDone={() => { close(); reload(); }} />}
      {dlg === "roles" && <RolesDialog userId={u.id} current={u.roles} self={self} onClose={close} onDone={() => { close(); reload(); }} />}
    </>
  );
}

function WalletDialog({ userId, balance, onClose, onDone }: { userId: number; balance: string; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [requestId] = useState(newRequestId); // one id per dialog: double-clicks cannot double-post
  const amt = toLatinDigits(amount).replace(/[^\d]/g, "");
  return (
    <Modal open onClose={onClose} title="اصلاح موجودی کیف پول">
      <p className="text-sm leading-7 text-ink-600">موجودی فعلی: <b>{toman(balance)}</b>. این عملیات به‌صورت سند دوطرفه در دفتر کل ثبت و در لاگ ممیزی ذخیره می‌شود.</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {(["credit", "debit"] as const).map((d) => (
          <button key={d} type="button" onClick={() => setDirection(d)}
            className={`rounded-xl border-2 p-3 text-sm font-bold ${direction === d ? (d === "credit" ? "border-brand-500 bg-brand-50 text-brand-800" : "border-danger-600 bg-danger-50 text-danger-600") : "border-ink-100 text-ink-500"}`}>
            {d === "credit" ? "افزایش (بستانکار)" : "کاهش (بدهکار)"}
          </button>
        ))}
      </div>
      <Field label="مبلغ (تومان)" className="mt-4" hint={amt ? toman(amt) : undefined}>
        <input className="input ltr text-left" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="دلیل (حداقل ۵ کاراکتر)" className="mt-3"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
      <div className="mt-5 flex gap-2">
        <button className={direction === "credit" ? "btn-primary" : "btn bg-danger-solid text-white"} disabled={busy || !amt || amt === "0" || reason.trim().length < 5}
          onClick={async () => { if (await run(() => api(`/admin/users/${userId}/wallet-adjust`, { body: { direction, amount: amt, reason: reason.trim(), request_id: requestId } }), "موجودی اصلاح شد.")) onDone(); }}>
          {busy ? <Spinner /> : "ثبت سند"}
        </button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}

function PointsDialog({ userId, onClose, onDone }: { userId: number; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [points, setPoints] = useState("");
  const [reason, setReason] = useState("");
  const [requestId] = useState(newRequestId);
  const n = parseInt(toLatinDigits(points).replace(/[^\d-]/g, ""), 10);
  return (
    <Modal open onClose={onClose} title="اعطا یا کسر امتیاز وفاداری">
      <Field label="امتیاز (برای کسر عدد منفی وارد کنید)"><input className="input ltr text-left" value={points} onChange={(e) => setPoints(e.target.value)} /></Field>
      <Field label="دلیل" className="mt-3"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></Field>
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy || !Number.isFinite(n) || n === 0 || reason.trim().length < 3}
          onClick={async () => { if (await run(() => api(`/admin/users/${userId}/loyalty`, { body: { points: n, reason: reason.trim(), request_id: requestId } }), "امتیاز ثبت شد.")) onDone(); }}>
          {busy ? <Spinner /> : "ثبت"}
        </button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}

function RolesDialog({ userId, current, self, onClose, onDone }: { userId: number; current: string[]; self: boolean; onClose: () => void; onDone: () => void }) {
  const { data: roles } = useAdminData<Role[]>("/admin/roles");
  const { run, busy } = useAction();
  const [sel, setSel] = useState<string[]>(current);
  const toggle = (c: string) => setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));
  return (
    <Modal open onClose={onClose} title="مدیریت نقش‌ها" wide>
      <p className="text-sm leading-7 text-ink-600">با تغییر نقش، نشست‌های کاربر باطل می‌شود و باید دوباره وارد شود. کارکنان برای ورود به کنسول باید ورود دومرحله‌ای را فعال کنند.</p>
      {!roles ? <div className="py-8 text-center"><Spinner /></div> : (
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {roles.map((r) => (
            <label key={r.code} className={`cursor-pointer rounded-xl border-2 p-3 ${sel.includes(r.code) ? "border-brand-500 bg-brand-50/50" : "border-ink-100"}`}>
              <div className="flex items-center gap-2">
                <input type="checkbox" checked={sel.includes(r.code)} onChange={() => toggle(r.code)} disabled={self && r.code === "owner"} />
                <b>{r.name}</b><span className="ltr text-xs text-ink-400">{r.code}</span>
              </div>
              <div className="mt-1 text-xs leading-6 text-ink-500">{faDigits(r.permissions.length)} دسترسی</div>
            </label>
          ))}
        </div>
      )}
      <div className="mt-5 flex gap-2">
        <button className="btn-primary" disabled={busy}
          onClick={async () => { if (await run(() => api(`/admin/users/${userId}/roles`, { method: "PUT", body: { roles: sel } }), "نقش‌ها به‌روزرسانی شد.")) onDone(); }}>
          {busy ? <Spinner /> : sel.length ? "ذخیره نقش‌ها" : "حذف همه نقش‌ها (تبدیل به مشتری)"}
        </button>
        <button className="btn-ghost" onClick={onClose}>انصراف</button>
      </div>
    </Modal>
  );
}
