import Link from "next/link";
import { Icon } from "@/components/Icon";
import { faDate, faDigits } from "@/lib/format";
import type { BlogCard as Card } from "@/lib/types";

const href = (slug: string) => `/blog/${encodeURIComponent(slug)}`;

function Cover({ p, className }: { p: Card; className: string }) {
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br from-brand-100 via-surface to-bubble-500/20 ${className}`}>
      {p.cover_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.cover_url} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
      ) : (
        <span className="absolute inset-0 grid place-items-center text-brand-300"><Icon name="file" className="h-12 w-12" /></span>
      )}
      {p.has_video && <span className="absolute bottom-3 left-3 grid h-10 w-10 place-items-center rounded-full bg-surface/90 text-brand-700 shadow-lg backdrop-blur" aria-label="ویدیو">▶</span>}
      {p.category && <span className="absolute right-3 top-3 rounded-full bg-surface/85 px-3 py-1 text-xs font-bold text-brand-700 backdrop-blur">{p.category.name}</span>}
    </div>
  );
}

export function Meta({ p, light = false }: { p: Card; light?: boolean }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${light ? "text-white/75" : "text-ink-400"}`}>
      {p.author && <span className="font-semibold">{p.author.name}</span>}
      {p.published_at && <time dateTime={p.published_at}>{faDate(p.published_at)}</time>}
      <span className="inline-flex items-center gap-1"><Icon name="clock" className="h-3.5 w-3.5" />{faDigits(p.reading_minutes)} دقیقه مطالعه</span>
    </div>
  );
}

export function BlogCard({ p }: { p: Card }) {
  return (
    <Link href={href(p.slug)} className="group card flex flex-col overflow-hidden transition hover:-translate-y-1 hover:shadow-[var(--shadow-soft)]">
      <Cover p={p} className="aspect-[16/9]" />
      <div className="flex flex-1 flex-col p-5">
        <h3 className="line-clamp-2 text-base font-black leading-7 text-ink-900 transition group-hover:text-brand-700">{p.title}</h3>
        {p.excerpt && <p className="mt-2 line-clamp-2 text-sm leading-7 text-ink-500">{p.excerpt}</p>}
        <div className="mt-auto pt-4"><Meta p={p} /></div>
      </div>
    </Link>
  );
}

export function BlogHero({ p }: { p: Card }) {
  return (
    <Link href={href(p.slug)} className="group relative block overflow-hidden rounded-[2rem] bg-night-900 shadow-[var(--shadow-soft)]">
      <Cover p={p} className="aspect-[16/10] opacity-80 md:aspect-[21/9]" />
      <div className="absolute inset-0 bg-gradient-to-t from-night-950 via-night-950/40 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-6 md:p-10">
        <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-sun-400 px-3 py-1 text-xs font-black text-night-900"><Icon name="star" className="h-3.5 w-3.5" />منتخب سردبیر</span>
        <h2 className="max-w-3xl text-xl font-black leading-9 text-white md:text-3xl md:leading-[3rem]">{p.title}</h2>
        {p.excerpt && <p className="mt-2 hidden max-w-2xl text-sm leading-7 text-white/80 md:block">{p.excerpt}</p>}
        <div className="mt-4"><Meta p={p} light /></div>
      </div>
    </Link>
  );
}
