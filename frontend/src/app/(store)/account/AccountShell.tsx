"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/Icon";
import { RequireAuth } from "@/components/RequireAuth";
import { useSession } from "@/components/providers";
import { maskPhone } from "@/lib/format";

const NAV = [
  ["/account", "user", "پیشخوان"], ["/account/orders", "orders", "سفارش‌ها"], ["/account/refunds", "refund", "بازگشت وجه"], ["/account/wallet", "wallet", "کیف پول"],
  ["/account/coupons", "tag", "کدهای تخفیف"],
  ["/account/wishlist", "heart", "علاقه‌مندی‌ها"], ["/account/alerts", "bell", "اطلاع موجودی"],
  ["/account/tickets", "ticket", "پشتیبانی"], ["/account/notifications", "bell", "اعلان‌ها"], ["/account/club", "badge", "باشگاه مشتریان"],
  ["/account/affiliate", "share", "همکاری در فروش"], ["/account/security", "shield", "امنیت و اتصال‌ها"], ["/account/verify-email", "check", "تأیید ایمیل"],
] as const;

export function AccountShell({ children }: { children: React.ReactNode }) {
  return <RequireAuth><Shell>{children}</Shell></RequireAuth>;
}

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "";
  const { user, unread } = useSession();
  return (
    <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] gap-6 px-3 py-6 md:px-4 md:py-8 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="min-w-0 scrollbar-none lg:sticky lg:top-44 lg:max-h-[calc(100dvh-12rem)] lg:self-start lg:overflow-y-auto lg:pb-2">
        <div className="card hidden p-5 lg:block">
          <div className="flex items-center gap-3">
            <span className="on-dark clay-icon h-12 w-12 bg-gradient-to-br from-brand-400 to-royal-700 text-lg font-black text-white">{(user?.full_name || "ک").charAt(0)}</span>
            <div className="min-w-0">
              <div className="truncate font-bold">{user?.full_name || "کاربر جی‌بی استور"}</div>
              <div className="ltr text-right text-xs text-ink-400">{maskPhone(user?.phone)}</div>
            </div>
          </div>
        </div>
        <nav className="-mx-1 mt-0 flex gap-2 overflow-x-auto px-1 pb-2 pt-1 scrollbar-none lg:card lg:mt-3 lg:flex-col lg:gap-0.5 lg:p-2" aria-label="منوی حساب">
          {NAV.map(([href, icon, label]) => {
            const active = href === "/account" ? pathname === href : pathname.startsWith(href);
            return (
              <Link key={href} href={href}
                className={`flex shrink-0 items-center gap-3 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm transition ${
                  active ? "bg-gradient-to-b from-brand-400 to-brand-solid font-bold text-white shadow-[0_10px_16px_-8px_rgb(101_66_245/0.75),inset_0_2px_3px_rgb(255_255_255/0.45),inset_0_-4px_6px_rgb(44_26_122/0.35)]" : "bg-surface/70 font-semibold text-ink-600 shadow-[var(--shadow-soft)] hover:-translate-y-0.5 hover:text-brand-700 lg:bg-transparent lg:shadow-none lg:hover:translate-y-0 lg:hover:bg-brand-50"}`}>
                <Icon name={icon} className="h-[18px] w-[18px]" /> {label}
                {href === "/account/notifications" && unread > 0 && <span className="mr-auto h-2 w-2 rounded-full bg-danger-solid" />}
              </Link>
            );
          })}
        </nav>
      </aside>
      <section className="min-w-0">{children}</section>
    </div>
  );
}
