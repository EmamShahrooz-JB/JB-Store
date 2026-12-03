"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { NAV_FALLBACK, isExternal, type NavLink } from "@/lib/navigation";
import type { Category } from "@/lib/types";
import { faDigits } from "@/lib/format";
import { Icon } from "./Icon";
import { LiveSearch } from "./LiveSearch";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";
import { useSession } from "./providers";

// Fixed utility destinations in the mobile drawer (the admin-editable header links are listed above them).
const DRAWER_TOOLS: [string, string][] = [["/categories", "همه دسته‌بندی‌ها"], ["/brands", "برندها"], ["/new", "تازه‌ها"], ["/offers", "پیشنهادهای ویژه"],
  ["/campaigns", "جشنواره‌ها"], ["/coupons", "کدهای تخفیف"], ["/compare", "مقایسهٔ محصولات"], ["/recently-viewed", "بازدیدهای اخیر"], ["/track", "پیگیری سفارش"],
  ["/support/chat", "پشتیبانی آنلاین"], ["/faq", "سؤالات متداول"], ["/about", "درباره ما"], ["/contact", "تماس با ما"]];

export function Header({ categories, links = NAV_FALLBACK.header_links }: { categories: Category[]; links?: NavLink[] }) {
  const { user, loading, cartCount, unread, logout } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenu(false);
    setDrawer(false);
  }, [pathname]);
  useEffect(() => {
    const close = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    document.body.style.overflow = drawer ? "hidden" : "";
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (setDrawer(false), setMenu(false));
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = ""; };
  }, [drawer]);

  return (
    <header className="sticky top-0 z-50 px-3 pt-3 md:px-4">
      <div className={`glass mx-auto max-w-7xl rounded-[2rem] transition-all duration-500 ${scrolled ? "shadow-[0_22px_40px_-20px_rgb(82_48_214/0.45)]" : ""}`}>
        <div className="flex h-[68px] items-center gap-2 px-2.5 sm:gap-3 md:gap-5 md:px-5">
          <button className="btn-ghost h-11 w-11 shrink-0 px-0 md:hidden" onClick={() => setDrawer(true)} aria-label="منو" aria-expanded={drawer}>
            <Icon name="menu" />
          </button>
          <span className="sm:hidden"><Logo size={42} /></span>
          <span className="hidden sm:inline-flex"><Logo /></span>
          <LiveSearch className="hidden flex-1 md:block" />
          <div className="mr-auto flex items-center gap-1.5 md:mr-0">
            <ThemeToggle className="btn-ghost hidden h-11 w-11 px-0 sm:inline-flex" />
            {user && (
              <Link href="/account/notifications" className="btn-ghost group relative hidden h-11 w-11 px-0 sm:inline-flex" aria-label="اعلان‌ها">
                <Icon name="bell" className="h-5 w-5 origin-top group-hover:animate-wiggle" />
                {unread > 0 && <span className="absolute right-2.5 top-2.5 h-2.5 w-2.5 animate-pulse rounded-full bg-danger-solid ring-2 ring-surface" />}
              </Link>
            )}
            <Link href="/cart" className="btn-outline group relative h-11 w-11 px-0" aria-label="سبد خرید">
              <Icon name="cart" className="h-5 w-5 transition group-hover:-rotate-12" />
              {cartCount > 0 && (
                <span key={cartCount} className="animate-pop absolute -left-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-gradient-to-b from-bubble-500 to-danger-solid px-1 text-[11px] font-black text-white shadow-[0_4px_8px_-2px_rgb(224_48_91/0.6),inset_0_1px_2px_rgb(255_255_255/0.6)]">
                  {faDigits(cartCount)}
                </span>
              )}
            </Link>
            {loading ? (
              <span className="skeleton h-11 w-24 rounded-2xl" />
            ) : user ? (
              <div className="relative" ref={menuRef}>
                <button className="btn-outline h-11 gap-2 px-3" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-brand-solid text-xs font-black text-white">{(user.full_name || "ک").charAt(0)}</span>
                  <span className="hidden max-w-28 truncate sm:inline">{user.full_name || "حساب من"}</span>
                  <Icon name="chevronDown" className={`h-4 w-4 text-ink-400 transition ${menu ? "rotate-180" : ""}`} />
                </button>
                {menu && (
                  <div className="card animate-pop absolute left-0 top-[56px] w-64 origin-top-left p-2 shadow-[var(--shadow-lift)]">
                    {[
                      ["/account", "user", "پیشخوان"], ["/account/orders", "box", "سفارش‌ها"], ["/account/wallet", "wallet", "کیف پول"],
["/account/wishlist", "heart", "علاقه‌مندی‌ها"], ["/account/tickets", "ticket", "پشتیبانی"], ["/account/club", "star", "باشگاه مشتریان"],
                      ["/account/affiliate", "share", "همکاری در فروش"], ["/account/security", "shield", "امنیت و اتصال‌ها"],
                    ].map(([href, icon, label]) => (
                      <Link key={href} href={href} className="group flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold text-ink-700 transition hover:bg-brand-50 hover:text-brand-700">
                        <span className="clay-icon h-8 w-8 rounded-xl bg-brand-50 text-brand-600 transition group-hover:scale-110"><Icon name={icon} className="h-[17px] w-[17px]" /></span> {label}
                      </Link>
                    ))}
                    <div className="my-1.5 border-t-2 border-dashed border-ink-100" />
                    <button onClick={async () => { await logout(); router.push("/"); }}
                      className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold text-danger-600 transition hover:bg-danger-50">
                      <span className="clay-icon h-8 w-8 rounded-xl bg-danger-50"><Icon name="logout" className="h-[17px] w-[17px]" /></span> خروج
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Link href={`/login?next=${encodeURIComponent(pathname || "/")}`} className="btn-primary h-11 px-4 sm:px-5"><span className="sm:hidden">ورود</span><span className="hidden sm:inline">ورود / ثبت‌نام</span></Link>
            )}
          </div>
        </div>
        <nav className="hidden h-12 items-center gap-1.5 overflow-x-auto border-t-2 border-dashed border-ink-100/80 px-4 text-sm scrollbar-none md:flex" aria-label="دسته‌بندی‌ها">
          <Link href="/products" className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-bold transition ${pathname === "/products" ? "bg-brand-50 text-brand-700 shadow-[var(--shadow-pressed)]" : "text-ink-800 hover:bg-surface hover:shadow-[var(--shadow-soft)]"}`}>
            <Icon name="grid" className="h-4 w-4 shrink-0 text-brand-600" /> <span className="whitespace-nowrap">همه محصولات</span>
          </Link>
          {categories.map((c) => (
            <Link key={c.id} href={`/category/${c.slug}`}
              className={`whitespace-nowrap rounded-full px-3.5 py-1.5 font-semibold transition ${pathname === `/category/${c.slug}` ? "bg-brand-50 text-brand-700 shadow-[var(--shadow-pressed)]" : "text-ink-500 hover:bg-surface hover:text-ink-900 hover:shadow-[var(--shadow-soft)]"}`}>
              {c.name}
            </Link>
          ))}
          <span className="mr-auto" />
          {links.map((l) => {
            const ext = isExternal(l.href);
            const active = !ext && (l.href === "/" ? pathname === "/" : pathname === l.href || pathname?.startsWith(l.href + "/"));
            const cls = l.highlight
              ? "flex items-center gap-1 whitespace-nowrap rounded-full bg-gradient-to-l from-danger-50 to-sun-100 px-3.5 py-1.5 font-bold text-danger-600 transition hover:scale-105"
              : `flex items-center gap-1 whitespace-nowrap rounded-full px-3.5 py-1.5 font-semibold transition ${active ? "bg-brand-50 text-brand-700" : "text-ink-500 hover:bg-surface hover:shadow-[var(--shadow-soft)]"}`;
            const inner = <>{l.highlight && <Icon name="percent" className="h-4 w-4" />}{l.label}</>;
            return ext
              ? <a key={l.href + l.label} href={l.href} target="_blank" rel="noopener noreferrer" className={cls}>{inner}</a>
              : <Link key={l.href + l.label} href={l.href} className={cls} aria-current={active ? "page" : undefined}>{inner}</Link>;
          })}
        </nav>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
          <div className="animate-fade absolute inset-0 bg-night-900/45 backdrop-blur-sm" onClick={() => setDrawer(false)} />
          <aside className="animate-drawer absolute inset-y-3 right-3 flex w-80 max-w-[88vw] flex-col rounded-[2rem] bg-gradient-to-b from-surface to-brand-50 p-5 shadow-[var(--shadow-lift)]">
            <div className="mb-5 flex items-center justify-between">
              <Logo />
              <button className="btn-outline h-10 w-10 px-0" onClick={() => setDrawer(false)} aria-label="بستن"><Icon name="x" /></button>
            </div>
            <LiveSearch className="mb-4" inputClass="input pr-11" placeholder="جست‌وجو…" onNavigate={() => setDrawer(false)} />
            <div className="flex-1 overflow-y-auto">
              <p className="mb-2 px-2 text-xs font-bold text-ink-400">دسته‌بندی‌ها</p>
              <Link href="/products" className="mb-1 flex items-center gap-2 rounded-2xl bg-brand-50 px-3 py-2.5 text-sm font-bold text-brand-700 transition hover:bg-surface hover:shadow-[var(--shadow-soft)]"><Icon name="grid" className="h-4 w-4" /> همه محصولات</Link>
              {categories.map((c, i) => (
                <Link key={c.id} href={`/category/${c.slug}`} style={{ animationDelay: `${i * 50 + 120}ms` }} className="animate-rise block rounded-2xl px-3 py-2.5 text-sm font-semibold text-ink-700 transition hover:bg-surface hover:shadow-[var(--shadow-soft)]">{c.name}</Link>
              ))}
              <div className="my-3 border-t-2 border-dashed border-ink-100" />
              {links.map((l) => isExternal(l.href)
                ? <a key={l.href + l.label} href={l.href} target="_blank" rel="noopener noreferrer" className="block rounded-2xl px-3 py-2.5 text-sm font-semibold text-ink-700 transition hover:bg-surface hover:shadow-[var(--shadow-soft)]">{l.label}</a>
                : <Link key={l.href + l.label} href={l.href} className={`block rounded-2xl px-3 py-2.5 text-sm font-semibold transition hover:bg-surface hover:shadow-[var(--shadow-soft)] ${l.highlight ? "text-danger-600" : "text-ink-700"}`}>{l.label}</Link>)}
              <div className="my-3 border-t-2 border-dashed border-ink-100" />
              <div className="mb-1 flex items-center justify-between gap-2 px-3 py-1.5 text-sm font-semibold text-ink-700 sm:hidden">
                <span>حالت نمایش</span>
                <ThemeToggle className="btn-outline h-10 w-10 px-0" />
              </div>
              {DRAWER_TOOLS.filter(([h]) => !links.some((l) => l.href === h)).map(([h, l]) => (
                <Link key={h} href={h} className="block rounded-2xl px-3 py-2.5 text-sm text-ink-600 transition hover:bg-surface hover:shadow-[var(--shadow-soft)]">{l}</Link>
              ))}
            </div>
          </aside>
        </div>
      )}
    </header>
  );
}

export function MobileTabBar() {
  const pathname = usePathname() || "/";
  const { cartCount } = useSession();
  const tabs = [
    ["/", "home", "خانه"], ["/products", "grid", "محصولات"], ["/cart", "cart", "سبد"], ["/account/orders", "box", "سفارش‌ها"], ["/account", "user", "حساب"],
  ] as const;
  return (
    <nav className="glass fixed inset-x-3 bottom-3 z-40 rounded-[1.75rem] pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="پیمایش اصلی">
      <div className="grid grid-cols-5 p-1.5">
        {tabs.map(([href, icon, label]) => {
          const active = href === "/" ? pathname === "/" : pathname === href || (href !== "/account" && pathname.startsWith(href));
          return (
            <Link key={href} href={href} className={`relative flex flex-col items-center gap-0.5 rounded-2xl py-2 text-[11px] font-bold transition-all duration-300 ${active ? "bg-gradient-to-b from-brand-400 to-brand-solid text-white shadow-[0_10px_16px_-8px_rgb(101_66_245/0.8),inset_0_2px_3px_rgb(255_255_255/0.45),inset_0_-4px_6px_rgb(44_26_122/0.35)]" : "text-ink-400"}`}>
              <Icon name={icon} className={`h-[22px] w-[22px] transition ${active ? "-translate-y-0.5" : ""}`} strokeWidth={active ? 2.2 : 1.8} />
              {label}
              {href === "/cart" && cartCount > 0 && (
                <span className="animate-pop absolute right-[calc(50%-20px)] top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger-solid px-1 text-[10px] font-black text-white">{faDigits(cartCount)}</span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
