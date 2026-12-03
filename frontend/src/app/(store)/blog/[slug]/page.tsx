import Link from "next/link";
import { notFound } from "next/navigation";
import { BlogCard, Meta } from "@/components/blog/BlogCard";
import { decodeSlug } from "@/components/blog/BlogListing";
import { ShareBar } from "@/components/blog/ShareBar";
import { TrackView } from "@/components/TrackView";
import { Video } from "@/components/blog/Video";
import { Toc } from "@/components/content/Toc";
import { Icon } from "@/components/Icon";
import { JsonLd } from "@/components/JsonLd";
import { ProductCard } from "@/components/ProductCard";
import { plainText, RichText } from "@/components/RichText";
import { faDigits } from "@/lib/format";
import { serverGet } from "@/lib/server";
import { abs } from "@/lib/site";
import type { BlogPost } from "@/lib/types";

type Props = { params: Promise<{ slug: string }> };

async function load(slug: string) {
  const r = await serverGet<BlogPost>(`/blog/posts/${encodeURIComponent(slug)}`, 60);
  if (!r) return null;
  const p = r.data;
  return { ...p, related: p.related || [], products: p.products || [], tags: p.tags || [] };
}

export async function generateMetadata({ params }: Props) {
  const slug = decodeSlug((await params).slug);
  const p = await load(slug);
  if (!p) return { title: "مقاله یافت نشد" };
  const description = p.seo_description || p.excerpt || plainText(p.body).slice(0, 160);
  const url = `/blog/${encodeURIComponent(slug)}`;
  return {
    title: p.seo_title || p.title, description, alternates: { canonical: url },
    openGraph: { type: "article", title: p.title, description, url, images: p.cover_url ? [abs(p.cover_url)] : undefined,
      publishedTime: p.published_at || undefined, modifiedTime: p.updated_at || undefined, authors: p.author ? [p.author.name] : undefined },
  };
}

export default async function BlogPostPage({ params }: Props) {
  const slug = decodeSlug((await params).slug);
  const p = await load(slug);
  if (!p) notFound();
  const url = abs(`/blog/${encodeURIComponent(slug)}`);
  return (
    <div className="mx-auto max-w-6xl px-3 py-6 md:px-4 md:py-8">
      <JsonLd data={[
        { "@context": "https://schema.org", "@type": p.video_url ? "VideoObject" : "BlogPosting", ...(p.video_url
            ? { name: p.title, description: p.excerpt || plainText(p.body).slice(0, 200), thumbnailUrl: p.cover_url ? [abs(p.cover_url)] : undefined, uploadDate: p.published_at, contentUrl: p.video_url }
            : { headline: p.title, description: p.excerpt || undefined, image: p.cover_url ? [abs(p.cover_url)] : undefined,
                datePublished: p.published_at, dateModified: p.updated_at || p.published_at, wordCount: plainText(p.body).split(" ").length,
                author: p.author ? { "@type": "Person", name: p.author.name, url: abs(`/blog/author/${encodeURIComponent(p.author.slug)}`) } : { "@type": "Organization", name: "JB Store" },
                publisher: { "@type": "Organization", name: "JB Store", logo: { "@type": "ImageObject", url: abs("/brand/jb-store-logo-512.png") } },
                mainEntityOfPage: url, inLanguage: "fa-IR", keywords: p.tags.join("، ") || undefined }) },
        { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
          { "@type": "ListItem", position: 1, name: "خانه", item: abs("/") },
          { "@type": "ListItem", position: 2, name: "مجله", item: abs("/blog") },
          ...(p.category ? [{ "@type": "ListItem", position: 3, name: p.category.name, item: abs(`/blog/category/${encodeURIComponent(p.category.slug)}`) }] : []),
          { "@type": "ListItem", position: p.category ? 4 : 3, name: p.title, item: url },
        ] },
      ]} />

      <nav className="mb-5 flex flex-wrap items-center gap-1.5 text-sm text-ink-400" aria-label="مسیر">
        <Link href="/" className="hover:text-brand-600">خانه</Link>/<Link href="/blog" className="hover:text-brand-600">مجله</Link>
        {p.category && <>/<Link href={`/blog/category/${encodeURIComponent(p.category.slug)}`} className="hover:text-brand-600">{p.category.name}</Link></>}
      </nav>

      <header className="mx-auto mb-8 max-w-3xl text-center">
        {p.category && <Link href={`/blog/category/${encodeURIComponent(p.category.slug)}`} className="inline-block rounded-full bg-brand-100 px-3 py-1 text-xs font-bold text-brand-700">{p.category.name}</Link>}
        <h1 className="mt-4 text-2xl font-black leading-[2.75rem] md:text-4xl md:leading-[3.5rem]">{p.title}</h1>
        {p.excerpt && <p className="mx-auto mt-4 max-w-2xl leading-8 text-ink-500">{p.excerpt}</p>}
        <div className="mt-5 flex justify-center"><Meta p={p} /></div>
      </header>

      {p.video_url ? <div className="mx-auto mb-10 max-w-4xl"><Video url={p.video_url} title={p.title} /></div>
        : p.cover_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.cover_url} alt={p.title} className="mx-auto mb-10 aspect-[21/9] w-full max-w-5xl rounded-[2rem] object-cover shadow-[var(--shadow-soft)]" />
        )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_260px]">
        <article className="card min-w-0 p-5 md:p-10">
          <RichText body={p.body} className="text-[1.02rem]" />
          {p.tags.length > 0 && (
            <div className="mt-8 flex flex-wrap gap-2 border-t border-ink-100 pt-6">
              {p.tags.map((t) => <Link key={t} href={`/blog?tag=${encodeURIComponent(t)}`} className="rounded-full bg-ink-50 px-3 py-1.5 text-xs font-semibold text-ink-600 transition hover:bg-brand-50 hover:text-brand-700">#{t}</Link>)}
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-ink-100 pt-6">
            <ShareBar title={p.title} />
            <TrackView type="blog_view" id={p.id} />
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-400"><Icon name="eye" className="h-4 w-4" />{faDigits(p.views)} بازدید</span>
          </div>
          {p.author && (
            <Link href={`/blog/author/${encodeURIComponent(p.author.slug)}`} className="mt-8 flex items-center gap-4 rounded-3xl bg-gradient-to-br from-brand-50 to-surface p-5 ring-1 ring-brand-100 transition hover:shadow-md">
              <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-brand-100 text-xl font-black text-brand-700">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.author.avatar_url ? <img src={p.author.avatar_url} alt="" className="h-full w-full object-cover" /> : p.author.name.slice(0, 1)}
              </span>
              <span className="min-w-0">
                <span className="text-xs text-ink-400">نویسنده</span>
                <span className="block font-black text-ink-900">{p.author.name}</span>
                {p.author.bio && <span className="mt-1 line-clamp-2 block text-sm leading-6 text-ink-500">{p.author.bio}</span>}
              </span>
            </Link>
          )}
        </article>
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Toc body={p.body} title="فهرست مطالب" />
          <Link href="/help" className="card flex items-center gap-3 p-4 text-sm font-bold text-ink-700 hover:text-brand-700"><Icon name="question" className="h-5 w-5 text-brand-600" />سؤال دارید؟ مرکز راهنما</Link>
        </aside>
      </div>

      {p.products.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-4 text-xl font-black">محصولات معرفی‌شده در این مطلب</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{p.products.map((x) => <ProductCard key={x.id} p={x} />)}</div>
        </section>
      )}
      {p.related.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-4 text-xl font-black">مطالب مرتبط</h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{p.related.map((r) => <BlogCard key={r.id} p={r} />)}</div>
        </section>
      )}
    </div>
  );
}
