import Link from "next/link";
import type { BlogCategory } from "@/lib/types";

/** Category chips + search box (GET form → works without JS). */
export function BlogNav({ cats, active, q = "" }: { cats: BlogCategory[]; active?: string; q?: string }) {
  const chip = (on: boolean) => `whitespace-nowrap rounded-full px-4 py-2 text-sm transition ${on ? "bg-inverse font-bold text-on-inverse shadow-md" : "bg-surface text-ink-600 ring-1 ring-ink-100 hover:text-brand-700 hover:ring-brand-200"}`;
  return (
    <div className="mb-8 flex flex-col gap-3 md:flex-row md:items-center">
      <nav className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1 scrollbar-none" aria-label="دسته‌های مجله">
        <Link href="/blog" className={chip(!active)}>همه</Link>
        {cats.map((c) => (
          <Link key={c.id} href={`/blog/category/${encodeURIComponent(c.slug)}`} className={chip(active === c.slug)}>
            {c.name}{typeof c.post_count === "number" && c.post_count > 0 ? <span className="mr-1 opacity-60">({c.post_count.toLocaleString("fa-IR")})</span> : null}
          </Link>
        ))}
      </nav>
      <form action="/blog" className="clay-in flex items-center gap-2 px-4 py-2 focus-within:ring-2 focus-within:ring-brand-300 md:w-72" role="search">
        <input name="q" defaultValue={q} placeholder="جستجو در مجله…" aria-label="جستجو در مجله" className="bare-input w-full bg-transparent text-sm outline-none placeholder:text-ink-400" />
        <button className="text-sm font-bold text-brand-700">جستجو</button>
      </form>
    </div>
  );
}

export function PageLinks({ base, page, pages, extra = "" }: { base: string; page: number; pages: number; extra?: string }) {
  if (pages <= 1) return null;
  const href = (p: number) => `${base}?page=${p}${extra}`;
  const nums = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 2);
  return (
    <nav className="mt-10 flex flex-wrap items-center justify-center gap-2" aria-label="صفحه‌بندی">
      {page > 1 && <Link href={href(page - 1)} rel="prev" className="rounded-xl bg-surface px-4 py-2 text-sm ring-1 ring-ink-100 hover:text-brand-700">قبلی</Link>}
      {nums.map((n, i) => (
        <span key={n} className="contents">
          {i > 0 && n - nums[i - 1] > 1 && <span className="px-1 text-ink-300">…</span>}
          <Link href={href(n)} aria-current={n === page ? "page" : undefined}
            className={`grid h-10 min-w-10 place-items-center rounded-xl px-3 text-sm ${n === page ? "bg-brand-solid font-bold text-white" : "bg-surface ring-1 ring-ink-100 hover:text-brand-700"}`}>{n.toLocaleString("fa-IR")}</Link>
        </span>
      ))}
      {page < pages && <Link href={href(page + 1)} rel="next" className="rounded-xl bg-surface px-4 py-2 text-sm ring-1 ring-ink-100 hover:text-brand-700">بعدی</Link>}
    </nav>
  );
}
