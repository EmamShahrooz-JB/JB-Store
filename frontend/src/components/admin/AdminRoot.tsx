"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import QRCode from "qrcode";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { faDigits, toLatinDigits } from "@/lib/format";
import { Icon } from "@/components/Icon";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BrandMark } from "@/components/Logo";
import { Spinner } from "@/components/ui";
import { useSession, useToast } from "@/components/providers";
import { CommandPalette } from "./CommandPalette";
import { NAV, navFor, type Badges, type NavItem } from "./nav";

const SUB_LABELS: [RegExp, string][] = [
  [/\/blog\/taxonomy\/?$/, "دسته‌ها و نویسندگان"],
  [/\/blog\/new\/?$/, "مطلب جدید"],
  [/\/blog\/\d+\/?$/, "ویرایش مطلب"],
];
function subLabel(path: string) {
  for (const [re, label] of SUB_LABELS) if (re.test(path)) return label;
  return "جزئیات";
}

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

  if (state === "loading") return <Center><div className="flex flex-col items-center gap-4 text-ink-300"><BrandMark size={52} priority /><Spinner className="h-6 w-6 text-brand-400" /></div></Center>;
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
  return (
    <main id="main" tabIndex={-1} className="console-aside relative grid min-h-screen place-items-center overflow-hidden px-4 py-10 outline-none">
      {/* soft aurora + hairline grid; purely decorative */}
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgb(255_255_255)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(60%_50%_at_50%_40%,#000,transparent)]" />
      <div aria-hidden className="animate-blob pointer-events-none absolute -top-40 right-[-10%] h-[28rem] w-[28rem] rounded-full bg-brand-solid/30 blur-3xl" />
      <div aria-hidden className="animate-blob pointer-events-none absolute -bottom-48 left-[-8%] h-[26rem] w-[26rem] rounded-full bg-bubble-500/15 blur-3xl [animation-delay:-6s]" />
      <div className="relative w-full">{children}</div>
    </main>
  );
}

function GateCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <Center>
      <div className="animate-console mx-auto w-full max-w-[400px]">
        <div className="mb-7 flex flex-col items-center gap-3 text-center text-white">
          <span className="relative">
            <span aria-hidden className="absolute inset-0 rounded-full bg-brand-500/50 blur-xl" />
            <BrandMark size={64} priority />
          </span>
          <div>
            <div className="text-lg font-black tracking-tight">کنسول مدیریت جی‌بی استور</div>
            <div className="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-300"><Icon name="lock" className="h-3.5 w-3.5" />اتصال امن · ویژه کارکنان</div>
          </div>
        </div>
        <div className="jb-console-gate rounded-[1.5rem] bg-surface p-6 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.6)] ring-1 ring-white/10 sm:p-7">
          <h1 className="text-lg font-black text-ink-900">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm leading-7 text-ink-500">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-ink-400"><Icon name="shield" className="h-3.5 w-3.5" />تمام فعالیت‌ها در لاگ ممیزی ثبت می‌شود.</p>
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
const COLLAPSE_KEY = "jb-console-rail";
const BADGE_TONE = { brand: "bg-brand-500 text-white", sun: "bg-sun-500 text-night-950", danger: "bg-danger-500 text-white" } as const;
const DOT_TONE = { brand: "bg-brand-400", sun: "bg-sun-500", danger: "bg-danger-500" } as const;

/** Lightweight counters for the sidebar (items waiting for staff). Best-effort: failures never disturb the page. */
function useBadges(pathname: string) {
  const [badges, setBadges] = useState<Badges>({});
  const last = useRef(0);
  const load = useCallback(async () => {
    last.current = Date.now();
    try {
      setBadges(await api<Badges>("/admin/badges"));
    } catch {
      /* counters are optional */
    }
  }, []);
  useEffect(() => {
    load();
    const tick = () => { if (document.visibilityState === "visible") load(); };
    const t = setInterval(tick, 60_000);
    const soon = () => { if (Date.now() - last.current > 1_500) load(); };
    window.addEventListener("focus", tick);
    window.addEventListener("jb:badges", soon);
    return () => { clearInterval(t); window.removeEventListener("focus", tick); window.removeEventListener("jb:badges", soon); };
  }, [load]);
  // Refresh after navigating (e.g. right after answering a ticket), throttled.
  useEffect(() => { if (Date.now() - last.current > 8_000) load(); }, [pathname, load]);
  return badges;
}

function Shell({ children }: { children: React.ReactNode }) {
  const { me, can, href, base } = useAdmin();
  const { logout } = useSession();
  const pathname = usePathname() || "";
  const router = useRouter();
  const [open, setOpen] = useState(false); // mobile drawer
  const [rail, setRail] = useState(false); // desktop: icon-only sidebar
  const [palette, setPalette] = useState(false);
  const badges = useBadges(pathname);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => { setRail(localStorage.getItem(COLLAPSE_KEY) === "1"); }, []);
  useEffect(() => {
    // e.code keeps the shortcut working on the Persian keyboard layout too.
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.code === "KeyK" || e.key.toLowerCase() === "k")) { e.preventDefault(); setPalette((p) => !p); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  useEffect(() => {
    document.body.style.overflow = open || palette ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [open, palette]);

  const toggleRail = () => setRail((r) => { localStorage.setItem(COLLAPSE_KEY, r ? "0" : "1"); return !r; });
  const current = navFor(base, pathname);
  const roleLabel = me.roles.map((r) => me.role_names[r] || r).join("، ");
  const displayName = me.full_name || faDigits(me.phone || "") || "مدیر";
  const initial = (me.full_name || "م").trim().charAt(0);
  const today = useMemo(() => {
    try {
      return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Tehran" }).format(new Date());
    } catch {
      return "";
    }
  }, []);
  const go = (h: string) => { setPalette(false); router.push(h); };
  const doLogout = async () => { await logout(); window.location.reload(); };
  const R = rail ? "lg:hidden" : ""; // hide-when-rail helper

  const navItem = (i: NavItem) => {
    const active = current?.item.path === i.path;
    const counts = (i.badge || []).map((b) => ({ ...b, n: badges[b.key] || 0 })).filter((b) => b.n > 0);
    const countText = counts.map((c) => `${faDigits(c.n)} ${c.hint}`).join(" · ");
    return (
      <li key={i.path}>
        <Link href={href(i.path)} aria-current={active ? "page" : undefined} title={rail ? [i.label, countText].filter(Boolean).join(" · ") : countText || undefined}
          className={`group relative flex items-center gap-3 rounded-xl px-2 py-1.5 text-[13.5px] transition ${rail ? "lg:justify-center lg:px-0" : ""} ${
            active ? "bg-white/[0.08] font-bold text-white" : "text-ink-300 hover:bg-white/[0.05] hover:text-white"}`}>
          {active && <span aria-hidden className="absolute -right-3 top-1/2 h-7 w-1 -translate-y-1/2 rounded-l-full bg-brand-400 shadow-[0_0_14px_2px_rgb(161_140_255/0.7)]" />}
          <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-[10px] transition ${active ? "tile tile-brand" : "bg-white/[0.04] text-ink-400 group-hover:bg-white/[0.08] group-hover:text-white"}`}>
            <Icon name={i.icon} className="h-[17px] w-[17px]" />
            {rail && counts.length > 0 && <span className={`absolute -left-1 -top-1 hidden h-2.5 w-2.5 rounded-full ring-2 ring-[#0f0a26] lg:block ${DOT_TONE[counts[0].tone]}`} />}
          </span>
          <span className={`min-w-0 flex-1 truncate ${R}`}>{i.label}</span>
          {counts.length > 0 && (
            <span className={`flex shrink-0 gap-1 ${R}`}>
              {counts.map((c) => (
                <span key={c.key} className={`min-w-[1.375rem] rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-black leading-4 ${BADGE_TONE[c.tone]}`}>
                  {c.n > 99 ? "+۹۹" : faDigits(c.n)}
                </span>
              ))}
            </span>
          )}
        </Link>
      </li>
    );
  };

  return (
    <div className="jb-console flex min-h-screen">
      <aside aria-label="منوی کنسول"
        className={`console-aside fixed inset-y-0 right-0 z-50 flex w-[276px] max-w-[86vw] flex-col text-white transition-[transform,width] duration-300 ease-out lg:sticky lg:top-0 lg:z-30 lg:h-screen lg:max-w-none lg:translate-x-0 ${
          rail ? "lg:w-[84px]" : "lg:w-[264px]"} ${open ? "translate-x-0 shadow-2xl" : "translate-x-full"}`}>
        <div className={`flex h-[72px] shrink-0 items-center gap-3 px-5 ${rail ? "lg:justify-center lg:px-0" : ""}`}>
          <Link href={href()} className="relative shrink-0" aria-label="داشبورد">
            <span aria-hidden className="absolute inset-0 rounded-full bg-brand-500/45 blur-md" />
            <BrandMark size={40} priority />
          </Link>
          <div className={`min-w-0 flex-1 leading-tight ${R}`}>
            <div className="text-[15px] font-black tracking-tight">کنسول مدیریت</div>
            <div className="mt-0.5 text-[11px] text-ink-400">جی‌بی استور</div>
          </div>
          <button className="grid h-9 w-9 place-items-center rounded-lg text-ink-300 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="بستن منو">
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        <div className={`shrink-0 px-4 pb-2 ${rail ? "lg:px-3" : ""}`}>
          <button type="button" onClick={() => setPalette(true)} title="جست‌وجوی سریع (Ctrl+K)"
            className={`flex h-10 w-full items-center gap-2.5 rounded-xl bg-white/[0.06] px-3 text-sm text-ink-300 ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white ${rail ? "lg:justify-center lg:px-0" : ""}`}>
            <Icon name="search" className="h-4 w-4 shrink-0" />
            <span className={`flex-1 text-right ${R}`}>جست‌وجو و پرش…</span>
            <span className={`ltr rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-300 ${R}`}>Ctrl K</span>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-4 pt-1" aria-label="منوی مدیریت">
          {NAV.map((g) => {
            const items = g.items.filter((i) => (!i.perm || can(...i.perm)) && (!i.anyPerm || i.anyPerm.some((x) => can(x))));
            if (!items.length) return null;
            return (
              <div key={g.group || "root"} className="mt-4 first:mt-2">
                {g.group && <div className={`mb-1.5 px-3 text-[11px] font-bold text-ink-500 ${R}`}>{g.group}</div>}
                {g.group && rail && <div aria-hidden className="mx-auto mb-2 hidden h-px w-8 bg-white/10 lg:block" />}
                <ul className="space-y-0.5">{items.map(navItem)}</ul>
              </div>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-white/[0.07] p-3">
          <div className={`flex items-center gap-2.5 rounded-xl bg-white/[0.04] p-2 ${rail ? "lg:flex-col lg:bg-transparent lg:p-0" : ""}`}>
            <Link href={href("/security")} title={`${displayName} — امنیت حساب من`}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-bubble-500 to-brand-solid text-sm font-black text-white ring-2 ring-white/10 transition hover:ring-brand-300/60">
              {initial}
            </Link>
            <div className={`min-w-0 flex-1 leading-tight ${R}`}>
              <div className="truncate text-[13px] font-bold">{displayName}</div>
              <div className="truncate text-[11px] text-ink-400">{roleLabel}</div>
            </div>
            <button onClick={doLogout} title="خروج" aria-label="خروج"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-400 transition hover:bg-danger-500/15 hover:text-danger-500">
              <Icon name="logout" className="h-[18px] w-[18px]" />
            </button>
          </div>
          <button onClick={toggleRail} aria-label={rail ? "باز کردن منو" : "جمع کردن منو"} title={rail ? "باز کردن منو" : undefined}
            className="mt-1.5 hidden h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold text-ink-500 transition hover:bg-white/5 hover:text-ink-200 lg:flex">
            <Icon name="chevron" className={`h-4 w-4 transition-transform ${rail ? "" : "rotate-180"}`} />
            {!rail && "جمع کردن منو"}
          </button>
        </div>
      </aside>
      {open && <button className="animate-fade fixed inset-0 z-40 bg-night-950/50 backdrop-blur-[2px] lg:hidden" aria-label="بستن منو" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-2 border-b border-ink-950/[0.06] bg-surface/80 px-3 backdrop-blur-xl sm:gap-3 md:px-8">
          <button className="btn-ghost h-10 w-10 shrink-0 p-0 lg:hidden" onClick={() => setOpen(true)} aria-label="منو"><Icon name="menu" className="h-5 w-5" /></button>
          <nav aria-label="مسیر" className="flex min-w-0 items-center gap-1.5 text-sm">
            <Link href={href()} className="hidden shrink-0 text-ink-400 transition hover:text-brand-700 sm:block" aria-label="داشبورد"><Icon name="home" className="h-4 w-4" /></Link>
            {current?.group && <><Icon name="chevron" className="hidden h-3.5 w-3.5 shrink-0 text-ink-300 sm:block" /><span className="hidden shrink-0 text-ink-400 md:inline">{current.group}</span></>}
            {current && (
              <>
                <Icon name="chevron" className="hidden h-3.5 w-3.5 shrink-0 text-ink-300 sm:block" />
                {current.exact
                  ? <span className="truncate font-bold text-ink-800">{current.item.label}</span>
                  : <Link href={href(current.item.path)} className="truncate font-semibold text-ink-500 transition hover:text-brand-700">{current.item.label}</Link>}
                {!current.exact && <><Icon name="chevron" className="h-3.5 w-3.5 shrink-0 text-ink-300" /><span className="shrink-0 font-bold text-ink-800">{subLabel(pathname)}</span></>}
              </>
            )}
          </nav>
          <div className="flex-1" />
          <button type="button" onClick={() => setPalette(true)}
            className="hidden h-10 w-60 shrink-0 items-center gap-2.5 rounded-xl bg-ink-50/80 px-3 text-sm text-ink-400 ring-1 ring-ink-950/[0.06] transition hover:bg-surface hover:ring-brand-300 md:flex xl:w-72">
            <Icon name="search" className="h-4 w-4" /><span className="flex-1 text-right">جست‌وجوی سریع…</span><span className="kbd">Ctrl K</span>
          </button>
          <button className="btn-ghost h-10 w-10 shrink-0 p-0 md:hidden" onClick={() => setPalette(true)} aria-label="جست‌وجوی سریع"><Icon name="search" className="h-5 w-5" /></button>
          {today && <span className="hidden shrink-0 items-center gap-1.5 text-xs font-semibold text-ink-500 2xl:inline-flex"><Icon name="calendar" className="h-4 w-4 text-ink-400" />{today}</span>}
          <ThemeToggle className="btn-ghost h-10 w-10 shrink-0 p-0" />
          <a href="/" target="_blank" rel="noopener" className="btn-outline h-10 shrink-0 px-3 text-xs" title="مشاهده فروشگاه در زبانه جدید">
            <Icon name="external" className="h-4 w-4" /><span className="hidden sm:inline">فروشگاه</span>
          </a>
        </header>
        <main id="main" tabIndex={-1} key={pathname} className="outline-none animate-console mx-auto w-full max-w-[1440px] flex-1 px-3 py-6 sm:px-4 md:px-8 md:py-8">{children}</main>
      </div>

      <CommandPalette open={palette} onClose={() => setPalette(false)} onGo={go} can={can} href={href} />
    </div>
  );
}

/** Wrap page content that needs a permission; shows a clear message instead of a broken page. */
export function RequirePerm({ perm, any, children }: { perm: string[]; any?: string[]; children: React.ReactNode }) {
  const { can } = useAdmin();
  if (!can(...perm) || (any && !any.some((x) => can(x)))) {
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
