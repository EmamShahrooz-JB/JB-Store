import { notFound } from "next/navigation";
import { BlogListing, decodeSlug, pageNum } from "@/components/blog/BlogListing";
import { Icon } from "@/components/Icon";
import { JsonLd } from "@/components/JsonLd";
import { serverGet } from "@/lib/server";
import { abs } from "@/lib/site";
import type { BlogAuthor } from "@/lib/types";
import Link from "next/link";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props) {
  const slug = decodeSlug((await params).slug);
  const a = await serverGet<BlogAuthor>(`/blog/authors/${encodeURIComponent(slug)}`, 120);
  return a ? { title: `${a.data.name} | نویسندهٔ مجلهٔ JB`, description: a.data.bio || undefined, alternates: { canonical: `/blog/author/${encodeURIComponent(slug)}` } } : { title: "نویسنده یافت نشد" };
}

export default async function BlogAuthorPage({ params, searchParams }: Props) {
  const slug = decodeSlug((await params).slug);
  const r = await serverGet<BlogAuthor>(`/blog/authors/${encodeURIComponent(slug)}`, 120);
  if (!r) notFound();
  const a = r.data;
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <JsonLd data={{ "@context": "https://schema.org", "@type": "Person", name: a.name, description: a.bio || undefined, image: a.avatar_url ? abs(a.avatar_url) : undefined, url: abs(`/blog/author/${encodeURIComponent(slug)}`) }} />
      <nav className="mb-4 flex gap-1.5 text-sm text-ink-400" aria-label="مسیر"><Link href="/" className="hover:text-brand-600">خانه</Link>/<Link href="/blog" className="hover:text-brand-600">مجله</Link>/<span className="font-semibold text-ink-600">{a.name}</span></nav>
      <header className="card mb-8 flex flex-col items-center gap-5 p-6 text-center md:flex-row md:text-right">
        <span className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-brand-100 to-bubble-500/30 text-3xl font-black text-brand-700">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {a.avatar_url ? <img src={a.avatar_url} alt={a.name} className="h-full w-full object-cover" /> : a.name.slice(0, 1)}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-black">{a.name}</h1>
          {a.bio && <p className="mt-2 max-w-2xl leading-8 text-ink-500">{a.bio}</p>}
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-ink-400"><Icon name="file" className="h-4 w-4" />{(a.post_count || 0).toLocaleString("fa-IR")} مطلب منتشرشده</p>
        </div>
      </header>
      <BlogListing base={`/blog/author/${encodeURIComponent(slug)}`} page={pageNum(sp.page)} author={slug} />
    </div>
  );
}
