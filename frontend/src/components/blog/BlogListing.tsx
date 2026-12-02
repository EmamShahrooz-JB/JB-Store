import Link from "next/link";
import { EmptyState } from "@/components/ui";
import { serverGet } from "@/lib/server";
import type { BlogCard as Card, BlogCategory } from "@/lib/types";
import { BlogCard, BlogHero } from "./BlogCard";
import { BlogNav, PageLinks } from "./BlogNav";

/** Server-rendered magazine listing shared by /blog, /blog/category/* and /blog/author/*. */
export async function BlogListing({ base, page, q = "", tag = "", category, author, hero = false }: {
  base: string; page: number; q?: string; tag?: string; category?: string; author?: string; hero?: boolean;
}) {
  const params = new URLSearchParams({ page: String(page), page_size: "12" });
  if (q) params.set("q", q);
  if (tag) params.set("tag", tag);
  if (category) params.set("category", category);
  if (author) params.set("author", author);
  const showHero = hero && page === 1 && !q && !tag;
  const [cats, list, featured] = await Promise.all([
    serverGet<BlogCategory[]>("/blog/categories", 120),
    serverGet<Card[]>(`/blog/posts?${params}`, 60),
    showHero ? serverGet<Card[]>("/blog/posts?featured=true&page_size=1", 60) : Promise.resolve(null),
  ]);
  const top = featured?.data?.[0];
  const items = (list?.data || []).filter((p) => !(top && p.id === top.id));
  const pages = list?.meta?.pages || 1;
  const extra = (q ? `&q=${encodeURIComponent(q)}` : "") + (tag ? `&tag=${encodeURIComponent(tag)}` : "");
  return (
    <>
      <BlogNav cats={cats?.data || []} active={category} q={q} />
      {tag && <p className="mb-5 text-sm text-ink-500">مطالب با برچسب <b className="text-ink-900">#{tag}</b> · <Link href={base} className="text-brand-700">حذف فیلتر</Link></p>}
      {q && <p className="mb-5 text-sm text-ink-500">نتایج جستجو برای «<b className="text-ink-900">{q}</b>»: {(list?.meta?.total || 0).toLocaleString("fa-IR")} مطلب</p>}
      {top && <div className="mb-8"><BlogHero p={top} /></div>}
      {!list ? (
        <EmptyState icon="alert" title="مجله در دسترس نیست" text="لطفاً چند لحظهٔ دیگر دوباره تلاش کنید." />
      ) : items.length === 0 && !top ? (
        <EmptyState icon="file" title={q || tag ? "مطلبی پیدا نشد" : "هنوز مطلبی منتشر نشده است"}
          text={q || tag ? "عبارت دیگری را جستجو کنید یا همهٔ مطالب را ببینید." : "به‌زودی راهنماها، آموزش‌ها و اخبار تازه اینجا منتشر می‌شوند."}
          action={<Link href={q || tag ? "/blog" : "/products"} className="btn-primary">{q || tag ? "همهٔ مطالب" : "مشاهدهٔ محصولات"}</Link>} />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{items.map((p) => <BlogCard key={p.id} p={p} />)}</div>
      )}
      <PageLinks base={base} page={page} pages={pages} extra={extra} />
    </>
  );
}

export const decodeSlug = (s: string) => { try { return s.includes("%") ? decodeURIComponent(s) : s; } catch { return s; } };
export const pageNum = (v?: string | string[]) => Math.max(1, Math.min(500, Number(Array.isArray(v) ? v[0] : v) || 1));
export const str = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v || "").slice(0, 80);
