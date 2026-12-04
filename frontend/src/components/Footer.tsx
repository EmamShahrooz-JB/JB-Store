import Link from "next/link";
import { Logo } from "./Logo";
import { Icon } from "./Icon";
import { Reveal } from "./motion";
import { TrustBadges } from "./content/TrustBadges";
import { NAV_FALLBACK, isExternal, type NavLink, type Navigation } from "@/lib/navigation";
import type { Trust } from "@/lib/pages";

// brand block spans 2 columns + one column per menu (static class names so Tailwind can see them)
const LG_COLS: Record<number, string> = { 0: "lg:grid-cols-2", 1: "lg:grid-cols-3", 2: "lg:grid-cols-4", 3: "lg:grid-cols-5", 4: "lg:grid-cols-6", 5: "lg:grid-cols-7" };

export function Footer({ bots, trust, nav = NAV_FALLBACK }: { bots?: { telegram: string | null; bale: string | null }; trust?: Trust; nav?: Navigation }) {
  const year = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", timeZone: "Asia/Tehran" }).format(new Date());
  const col = "space-y-1 text-sm text-ink-500";
  const lk = "inline-block rounded-lg py-1.5 font-medium transition hover:-translate-x-1 hover:text-brand-600";
  return (
    <footer className="mt-24 px-3 pb-28 md:px-4 md:pb-8">
      <Reveal>
        <div className="on-dark relative mx-auto max-w-7xl overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-night-800 via-night-900 to-night-950 text-white shadow-[0_40px_60px_-30px_rgb(28_22_66/0.8),inset_0_4px_8px_rgb(255_255_255/0.12),inset_0_-8px_16px_rgb(0_0_0/0.35)]">
          <span className="pointer-events-none absolute -left-16 -top-16 h-64 w-64 animate-float-slow rounded-full bg-brand-500/40" aria-hidden="true" />
          <span className="pointer-events-none absolute -bottom-20 right-1/4 h-52 w-52 animate-float-rev rounded-full bg-bubble-500/25" aria-hidden="true" />
          <div className={`relative grid gap-10 p-8 sm:grid-cols-2 md:p-12 ${LG_COLS[nav.footer_columns.length] || "lg:grid-cols-6"}`}>
            <div className="sm:col-span-2">
              <Logo tone="light" size={64} />
              <p className="mt-5 max-w-md text-sm leading-8 text-ink-200">
                {nav.footer_tagline}
              </p>
              <Link href="/logo" className="mt-3 inline-flex items-center gap-2 rounded-lg py-2 text-xs text-ink-200 transition hover:text-white">
                استودیوی لوگوی جی‌بی استور <span aria-hidden="true">↗</span>
              </Link>
              {(bots?.telegram || bots?.bale) && (
                <div className="mt-5 flex flex-wrap gap-2">
                  {bots?.telegram && <a href={bots.telegram} target="_blank" rel="noopener noreferrer" className="btn-outline h-10"><Icon name="telegram" className="h-4 w-4 text-sky-500" /> ربات تلگرام</a>}
                  {bots?.bale && <a href={bots.bale} target="_blank" rel="noopener noreferrer" className="btn-outline h-10"><Icon name="chat" className="h-4 w-4 text-brand-600" /> ربات بله</a>}
                </div>
              )}
            </div>
            {nav.footer_columns.map((c) => <FooterCol key={c.title} title={c.title} lk={lk} col={col} links={c.links} />)}
          </div>
          <div className="relative flex flex-col items-center justify-between gap-2 border-t-2 border-dashed border-white/10 px-8 py-5 text-xs text-ink-300 md:flex-row md:px-12">
            <span>© {year} JB Store — تمامی حقوق محفوظ است.</span>
            <span className="inline-flex items-center gap-1.5"><Icon name="shield" className="h-4 w-4 text-mint-500" /> پرداخت امن · تحویل سریع · پشتیبانی واقعی</span>
            {trust && <TrustBadges trust={trust} compact />}
          </div>
        </div>
      </Reveal>
    </footer>
  );
}

function FooterCol({ title, links, lk, col }: { title: string; links: NavLink[]; lk: string; col: string }) {
  return (
    <div>
      <h2 className="mb-3 text-sm font-black text-sun-400">{title}</h2>
      <ul className={col.replace("text-ink-500", "text-ink-200")}>
        {links.map((l) => (
          <li key={l.href + l.label}>
            {isExternal(l.href) ? <a href={l.href} target="_blank" rel="noopener noreferrer" className={lk}>{l.label}</a>
              : <Link href={l.href} className={`${lk} ${l.highlight ? "text-sun-400" : ""}`}>{l.label}</Link>}
          </li>
        ))}
      </ul>
    </div>
  );
}
