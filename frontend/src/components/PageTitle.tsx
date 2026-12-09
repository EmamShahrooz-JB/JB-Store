import Link from "next/link";
import { Icon } from "./Icon";

/** Unified storefront page heading: breadcrumb + title + optional subtitle/icon/actions. */
export function PageTitle({ title, subtitle, icon, crumbs = [], actions, tone = "brand" }: {
  title: string; subtitle?: React.ReactNode; icon?: string; crumbs?: [string, string][]; actions?: React.ReactNode;
  tone?: "brand" | "sun" | "danger" | "mint";
}) {
  const g = { brand: "from-brand-50 to-brand-100 text-brand-600", sun: "from-sun-100 to-sun-400/40 text-sun-700", danger: "from-danger-50 to-bubble-500/20 text-danger-600", mint: "from-mint-100 to-mint-100 text-mint-600" }[tone];
  return (
    <header className="mb-6" data-reveal="0">
      <nav className="mb-3 flex flex-wrap items-center gap-1.5 text-sm text-ink-400" aria-label="مسیر">
        <Link href="/" className="hover:text-brand-600">خانه</Link>
        {crumbs.map(([href, label]) => <span key={href} className="contents"><span>/</span><Link href={href} className="hover:text-brand-600">{label}</Link></span>)}
        <span>/</span><span className="font-semibold text-ink-600">{title}</span>
      </nav>
      <div className="flex flex-wrap items-center gap-4">
        {icon ? (
          <span className={`clay-icon drift h-14 w-14 shrink-0 bg-gradient-to-br ${g}`}><Icon name={icon} className="h-7 w-7" /></span>
        ) : (
          <span className="h-9 w-2.5 rounded-full bg-gradient-to-b from-brand-400 to-bubble-500" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-black md:text-3xl">{title}</h1>
          {subtitle && <p className="mt-1.5 max-w-3xl text-sm leading-7 text-ink-500 md:text-base">{subtitle}</p>}
        </div>
        {actions}
      </div>
    </header>
  );
}
