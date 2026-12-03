"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { faDateTime } from "@/lib/format";
import { Icon } from "./Icon";
import { useSession } from "./providers";

export type SiteStatus = { mode: "open" | "maintenance" | "closed"; message: string | null; until: string | null };

/** Maintenance / store-disabled gate. The real enforcement is server-side (checkout & payments return 503);
 *  this hides the storefront from customers while staff keep browsing with a warning banner. */
export function SiteGate({ status, children }: { status: SiteStatus | null; children: React.ReactNode }) {
  const { user, loading } = useSession();
  const path = usePathname() || "/";
  if (!status || status.mode === "open") return <>{children}</>;
  const staff = !!user?.is_staff && (user.roles?.length || 0) > 0;
  if (staff) {
    return (
      <>
        <div className="sticky top-0 z-[60] flex items-center justify-center gap-2 bg-sun-400 px-3 py-2 text-center text-xs font-bold text-night-900">
          <Icon name="alert" className="h-4 w-4" />
          {status.mode === "maintenance" ? "حالت به‌روزرسانی فعال است" : "فروشگاه غیرفعال است"} — مشتریان صفحهٔ اطلاع‌رسانی را می‌بینند و خرید برایشان مسدود است.
        </div>
        {children}
      </>
    );
  }
  if (path.startsWith("/login")) return <>{children}</>; // staff must still be able to sign in
  if (loading) return <div className="grid min-h-screen place-items-center"><span className="h-10 w-10 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" aria-label="در حال بارگذاری" /></div>;
  const maint = status.mode === "maintenance";
  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-gradient-to-br from-brand-50 via-surface to-bubble-500/10 px-4">
      <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-brand-300/30 blur-3xl" aria-hidden="true" />
      <div className="absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-sun-400/30 blur-3xl" aria-hidden="true" />
      <div className="relative max-w-lg text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/jb-store-logo-192.webp" alt="JB Store" width={88} height={88} className="mx-auto mb-6 rounded-3xl shadow-lg" />
        <span className="clay-icon mx-auto mb-5 h-16 w-16 animate-float bg-gradient-to-br from-sun-400 to-[#ff8a3d] text-white"><Icon name={maint ? "cog" : "lock"} className="h-8 w-8" /></span>
        <h1 className="text-2xl font-black md:text-3xl">{maint ? "در حال به‌روزرسانی هستیم" : "فروشگاه موقتاً غیرفعال است"}</h1>
        <p className="mt-4 leading-8 text-ink-600">{status.message || (maint ? "برای ارائهٔ خدمات بهتر در حال انجام به‌روزرسانی هستیم. به‌زودی برمی‌گردیم." : "امکان ثبت سفارش در حال حاضر وجود ندارد.")}</p>
        {maint && status.until && <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-sm font-bold text-ink-700 shadow"><Icon name="clock" className="h-4 w-4 text-brand-600" />بازگشایی تقریبی: {faDateTime(status.until)}</p>}
        <p className="mt-6 text-sm text-ink-500">سفارش‌ها، کیف پول و اطلاعات شما محفوظ است. وضعیت سفارش‌های قبلی را از ربات تلگرام یا بله پیگیری کنید.</p>
        <div className="mt-6 flex justify-center gap-3"><button onClick={() => window.location.reload()} className="btn-primary">بررسی دوباره</button><Link href="/login" className="btn-outline">ورود کارکنان</Link></div>
      </div>
    </main>
  );
}
