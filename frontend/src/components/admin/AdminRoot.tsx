"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import QRCode from "qrcode";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { faDigits, toLatinDigits } from "@/lib/format";
import { Icon } from "@/components/Icon";
import { BrandMark } from "@/components/Logo";
import { Spinner } from "@/components/ui";
import { useSession, useToast } from "@/components/providers";

// ------------------------------------------------------------------ context
export type AdminMe = {
  id: number; phone: string | null; full_name: string | null; roles: string[]; role_names: Record<string, string>;
  permissions: string[]; totp_enabled: boolean; mfa_passed: boolean; mfa_policy: boolean;
};
type Ctx = { base: string; me: AdminMe; can: (...perms: string[]) => boolean; href: (p?: string) => string; reloadMe: () => Promise<void> };
const AdminCtx = createContext<Ctx | null>(null);
export function useAdmin() {
  const c = useContext(AdminCtx);
  if (!c) throw new Error("AdminCtx missing");
  return c;
}

// ------------------------------------------------------------------ navigation (filtered by permission)
type NavItem = { path: string; label: string; icon: string; perm?: string[] };
const NAV: { group: string; items: NavItem[] }[] = [
  { group: "", items: [{ path: "", label: "داشبورد", icon: "chart", perm: ["dashboard.view"] }] },
  { group: "فروش", items: [
    { path: "/orders", label: "سفارش‌ها", icon: "cart", perm: ["orders.view"] },
    { path: "/tickets", label: "تیکت‌ها", icon: "ticket", perm: ["tickets.manage"] },
    { path: "/users", label: "کاربران", icon: "users", perm: ["users.view"] },
  ] },
  { group: "کاتالوگ", items: [
    { path: "/products", label: "محصولات", icon: "box", perm: ["products.manage"] },
    { path: "/categories", label: "دسته‌بندی‌ها", icon: "layers", perm: ["products.manage"] },
    { path: "/providers", label: "تأمین‌کنندگان", icon: "server", perm: ["providers.manage"] },
  ] },
  { group: "مالی و بازاریابی", items: [
    { path: "/finance", label: "گزارش‌های مالی", icon: "coin", perm: ["finance.view"] },
    { path: "/coupons", label: "کدهای تخفیف", icon: "percent", perm: ["coupons.manage"] },
    { path: "/giftcards", label: "گیفت کارت", icon: "gift", perm: ["coupons.manage"] },
    { path: "/affiliates", label: "همکاری در فروش", icon: "share", perm: ["affiliates.manage"] },
  ] },
  { group: "سیستم", items: [
    { path: "/settings", label: "تنظیمات و نرخ ارز", icon: "cog", perm: ["settings.manage"] },
    { path: "/content", label: "محتوا و بنرها", icon: "file", perm: ["settings.manage"] },
    { path: "/audit", label: "لاگ ممیزی", icon: "list", perm: ["audit.view"] },
    { path: "/security", label: "امنیت حساب من", icon: "shield" },
  ] },
];

// ------------------------------------------------------------------ root
type GateState = "loading" | "login" | "denied" | "mfa_setup" | "mfa_verify" | "ready";

export function AdminRoot({ base, children }: { base: string; children: React.ReactNode }) {
  const [state, setState] = useState<GateState>("loading");
  const [me, setMe] = useState<AdminMe | null>(null);

  const loadMe = useCallback(async () => {
    try {
      const m = await api<AdminMe>("/admin/me");
      setMe(m);
      if (m.mfa_policy && !m.totp_enabled) setState("mfa_setup");
      else if ((m.mfa_policy || m.totp_enabled) && !m.mfa_passed) setState("mfa_verify");
      else setState("ready");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setState("login");
      else setState("denied");
    }
  }, []);
  useEffect(() => { loadMe(); }, [loadMe]);

  // Any later 403 mfa_required / 401 (session revoked, roles changed) sends the admin back through the gate.
  useEffect(() => {
    const h = () => loadMe();
    window.addEventListener("jb-admin-reauth", h);
    return () => window.removeEventListener("jb-admin-reauth", h);
  }, [loadMe]);

  const ctx = useMemo<Ctx | null>(() => me && {
    base, me, reloadMe: loadMe,
    can: (...perms: string[]) => perms.every((p) => me.permissions.includes(p)),
    href: (p = "") => base + p,
  }, [base, me, loadMe]);

  if (state === "loading") return <Center><Spinner className="h-8 w-8 text-brand-500" /></Center>;
  if (state === "login") return <AdminLogin onDone={loadMe} />;
  if (state === "denied") return <Denied />;
  if (state === "mfa_setup") return <MfaSetup onDone={loadMe} />;
  if (state === "mfa_verify") return <MfaVerify onDone={loadMe} />;
  return (
    <AdminCtx.Provider value={ctx}>
      <Shell>{children}</Shell>
    </AdminCtx.Provider>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="grid min-h-screen place-items-center bg-ink-950 px-4">{children}</div>;
}

function GateCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <Center>
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2 text-white">
          <BrandMark size={56} priority />
          <span className="text-lg font-extrabold">کنسول مدیریت</span>
        </div>
        <div className="rounded-3xl bg-white p-6 shadow-[var(--shadow-lift)]">
          <h1 className="text-lg font-extrabold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm leading-7 text-ink-500">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
        <p className="mt-6 text-center text-xs text-ink-400">تمام فعالیت‌ها در لاگ ممیزی ثبت می‌شود.</p>
      </div>
    </Center>
  );
}

function AdminLogin({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const { refresh } = useSession();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [busy, setBusy] = useState(false);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/auth/otp/request", { body: { phone: toLatinDigits(phone) } });
      setStep("code");
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/auth/otp/verify", { body: { phone: toLatinDigits(phone), code: toLatinDigits(code) } });
      await refresh();
      onDone();
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <GateCard title="ورود کارکنان" subtitle={step === "phone" ? "شماره موبایل ثبت‌شده در سیستم را وارد کنید." : `کد ارسال‌شده به ${faDigits(phone)} را وارد کنید.`}>
      {step === "phone" ? (
        <form onSubmit={send} className="space-y-4">
          <input className="input ltr text-center text-lg tracking-widest" inputMode="tel" autoComplete="tel" placeholder="09xxxxxxxxx"
            value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="شماره موبایل" required />
          <button className="btn-primary w-full" disabled={busy || phone.length < 10}>{busy ? <Spinner /> : "دریافت کد"}</button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4">
          <input className="input ltr text-center text-2xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" maxLength={8}
            value={code} onChange={(e) => setCode(e.target.value)} aria-label="کد یکبار مصرف" autoFocus required />
          <button className="btn-primary w-full" disabled={busy || code.length < 4}>{busy ? <Spinner /> : "ورود"}</button>
          <button type="button" className="btn-ghost w-full" onClick={() => { setStep("phone"); setCode(""); }}>تغییر شماره</button>
        </form>
      )}
    </GateCard>
  );
}

function Denied() {
  const { logout } = useSession();
  return (
    <GateCard title="دسترسی ندارید" subtitle="این حساب مجوز ورود به کنسول مدیریت را ندارد. اگر به‌تازگی نقش شما تغییر کرده، دوباره وارد شوید.">
      <div className="flex gap-2">
        <button className="btn-dark flex-1" onClick={async () => { await logout(); window.location.reload(); }}>ورود با حساب دیگر</button>
        <Link href="/" className="btn-outline">فروشگاه</Link>
      </div>
    </GateCard>
  );
}

function TotpInput({ onSubmit, busy, label }: { onSubmit: (code: string) => void; busy: boolean; label: string }) {
  const [code, setCode] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(toLatinDigits(code)); }} className="space-y-4">
      <input className="input ltr text-center text-2xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
        value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d۰-۹]/g, ""))} aria-label="کد ۶ رقمی" autoFocus required />
      <button className="btn-primary w-full" disabled={busy || code.length !== 6}>{busy ? <Spinner /> : label}</button>
    </form>
  );
}

function MfaSetup({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<{ secret: string; otpauth_uri: string } | null>(null);
  const [qr, setQr] = useState<string>("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ secret: string; otpauth_uri: string }>("/auth/mfa/setup", { method: "POST" })
      .then(async (d) => {
        setData(d);
        setQr(await QRCode.toDataURL(d.otpauth_uri, { margin: 1, width: 220, color: { dark: "#1c1642", light: "#ffffff" } }));
      })
      .catch((e) => toast("error", (e as Error).message));
  }, [toast]);
  const enable = async (code: string) => {
    setBusy(true);
    try {
      await api("/auth/mfa/enable", { body: { code } });
      toast("success", "احراز هویت دومرحله‌ای فعال شد.");
      onDone();
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <GateCard title="فعال‌سازی ورود دومرحله‌ای" subtitle="ورود به کنسول بدون کد دومرحله‌ای ممکن نیست. با Google Authenticator، Microsoft Authenticator یا هر برنامه TOTP دیگر کد زیر را اسکن کنید.">
      {!data ? <div className="grid h-40 place-items-center"><Spinner className="h-6 w-6 text-brand-600" /></div> : (
        <div className="space-y-4">
          {qr && <img src={qr} alt="QR کد احراز هویت" className="mx-auto h-48 w-48 rounded-xl border border-ink-100" />}
          <details className="rounded-xl bg-ink-50 p-3 text-xs">
            <summary className="cursor-pointer font-semibold text-ink-700">اسکن ممکن نیست؟ کلید را دستی وارد کنید</summary>
            <code className="ltr mt-2 block break-all font-mono text-sm text-ink-900">{data.secret}</code>
          </details>
          <TotpInput onSubmit={enable} busy={busy} label="تأیید و فعال‌سازی" />
        </div>
      )}
    </GateCard>
  );
}

function MfaVerify({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const { logout } = useSession();
  const [busy, setBusy] = useState(false);
  const verify = async (code: string) => {
    setBusy(true);
    try {
      await api("/auth/mfa/verify", { body: { code } });
      onDone();
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <GateCard title="کد دومرحله‌ای" subtitle="کد ۶ رقمی برنامه احراز هویت را وارد کنید.">
      <TotpInput onSubmit={verify} busy={busy} label="ادامه" />
      <button className="btn-ghost mt-2 w-full" onClick={async () => { await logout(); window.location.reload(); }}>خروج</button>
    </GateCard>
  );
}

// ------------------------------------------------------------------ shell
function Shell({ children }: { children: React.ReactNode }) {
  const { me, can, href, base } = useAdmin();
  const { logout } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);

  const isActive = (p: string) => (p === "" ? pathname === base || pathname === base + "/" : pathname.startsWith(base + p));
  const roleLabel = me.roles.map((r) => me.role_names[r] || r).join("، ");

  const nav = (
    <nav className="flex flex-col gap-5 px-3 pb-6" aria-label="منوی مدیریت">
      {NAV.map((g) => {
        const items = g.items.filter((i) => !i.perm || can(...i.perm));
        if (!items.length) return null;
        return (
          <div key={g.group || "root"}>
            {g.group && <div className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-ink-500">{g.group}</div>}
            <ul className="space-y-0.5">
              {items.map((i) => (
                <li key={i.path}>
                  <Link href={href(i.path)}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${isActive(i.path) ? "bg-white/10 font-bold text-white" : "text-ink-300 hover:bg-white/5 hover:text-white"}`}>
                    <Icon name={i.icon} className="h-[18px] w-[18px]" />{i.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-ink-50 lg:grid lg:grid-cols-[256px_1fr]">
      <aside className={`fixed inset-y-0 right-0 z-40 w-64 overflow-y-auto bg-ink-950 transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? "translate-x-0" : "translate-x-full"}`}>
        <div className="flex h-20 items-center gap-2.5 px-5 text-white">
          <BrandMark size={44} priority />
          <div className="leading-tight"><div className="text-sm font-extrabold">کنسول مدیریت</div><div className="text-[11px] text-ink-400">جی‌بی استور</div></div>
        </div>
        {nav}
      </aside>
      {open && <button className="fixed inset-0 z-30 bg-ink-950/50 lg:hidden" aria-label="بستن منو" onClick={() => setOpen(false)} />}
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-ink-100 bg-white/90 px-4 backdrop-blur md:px-8">
          <button className="btn-ghost h-10 w-10 p-0 lg:hidden" onClick={() => setOpen(true)} aria-label="منو"><Icon name="menu" /></button>
          <div className="flex-1" />
          <Link href="/" target="_blank" className="btn-ghost hidden h-9 text-xs sm:inline-flex"><Icon name="external" className="h-4 w-4" />مشاهده فروشگاه</Link>
          <div className="hidden text-left leading-tight sm:block">
            <div className="text-sm font-bold">{me.full_name || faDigits(me.phone || "")}</div>
            <div className="text-[11px] text-ink-500">{roleLabel}</div>
          </div>
          <button className="btn-outline h-9 px-3 text-xs" onClick={async () => { await logout(); router.refresh(); window.location.reload(); }}>
            <Icon name="logout" className="h-4 w-4" />خروج
          </button>
        </header>
        <main className="mx-auto max-w-[1400px] px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}

/** Wrap page content that needs a permission; shows a clear message instead of a broken page. */
export function RequirePerm({ perm, children }: { perm: string[]; children: React.ReactNode }) {
  const { can } = useAdmin();
  if (!can(...perm)) {
    return (
      <div className="card p-10 text-center">
        <Icon name="lock" className="mx-auto h-10 w-10 text-ink-300" />
        <h2 className="mt-3 text-lg font-bold">به این بخش دسترسی ندارید</h2>
        <p className="mt-1 text-sm text-ink-500">برای دریافت دسترسی با مالک فروشگاه تماس بگیرید.</p>
      </div>
    );
  }
  return <>{children}</>;
}
