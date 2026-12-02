import { notFound } from "next/navigation";
import { BlogListing, decodeSlug, pageNum } from "@/components/blog/BlogListing";
import { PageTitle } from "@/components/PageTitle";
import { serverGet } from "@/lib/server";
import type { BlogCategory } from "@/lib/types";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function load(slug: string) {
  const cats = await serverGet<BlogCategory[]>("/blog/categories", 120);
  return cats?.data.find((c) => c.slug === slug) || null;
}

export async function generateMetadata({ params }: Props) {
  const slug = decodeSlug((await params).slug);
  const c = await load(slug);
  return c ? { title: `${c.name} | مجلهٔ JB`, description: c.description || undefined, alternates: { canonical: `/blog/category/${encodeURIComponent(slug)}` } } : { title: "دسته یافت نشد" };
}

export default async function BlogCategoryPage({ params, searchParams }: Props) {
  const slug = decodeSlug((await params).slug);
  const c = await load(slug);
  if (!c) notFound();
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title={c.name} icon="layers" subtitle={c.description || undefined} crumbs={[["/blog", "مجله"]]} />
      <BlogListing base={`/blog/category/${encodeURIComponent(slug)}`} page={pageNum(sp.page)} category={slug} />
    </div>
  );
}
