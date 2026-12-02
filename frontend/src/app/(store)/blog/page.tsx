import { BlogListing, pageNum, str } from "@/components/blog/BlogListing";
import { PageTitle } from "@/components/PageTitle";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props) {
  const sp = await searchParams;
  const q = str(sp.q);
  return {
    title: q ? `جستجوی «${q}» در مجله` : "مجلهٔ JB — راهنما، آموزش و اخبار دیجیتال",
    description: "راهنمای خرید، آموزش استفاده از گیفت‌کارت‌ها و اشتراک‌ها، نقد و بررسی و اخبار دنیای محصولات دیجیتال.",
    alternates: { canonical: "/blog" },
    robots: q ? { index: false } : undefined,
  };
}

export default async function BlogPage({ searchParams }: Props) {
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="مجلهٔ JB" icon="file" subtitle="راهنمای خرید، آموزش‌های قدم‌به‌قدم، نقد و بررسی و تازه‌های دنیای محصولات دیجیتال." />
      <BlogListing base="/blog" page={pageNum(sp.page)} q={str(sp.q)} tag={str(sp.tag)} hero />
    </div>
  );
}
