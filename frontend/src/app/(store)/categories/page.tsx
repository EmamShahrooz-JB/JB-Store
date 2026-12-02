import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Reveal } from "@/components/motion";
import { PageTitle } from "@/components/PageTitle";
import { CatIcon, EmptyState } from "@/components/ui";
import { faDigits } from "@/lib/format";
import { serverGet } from "@/lib/server";
import type { Category } from "@/lib/types";

export const metadata = { title: "همه دسته‌بندی‌ها", description: "فهرست کامل دسته‌بندی محصولات و خدمات دیجیتال جی‌بی استور.", alternates: { canonical: "/categories" } };

export default async function CategoriesPage() {
  const res = await serverGet<Category[]>("/categories", 60);
  const all = res?.data || [];
  const roots = all.filter((c) => !c.parent_id);
  const children = (id: number) => all.filter((c) => c.parent_id === id);
  const total = (c: Category) => (c.product_count || 0) + children(c.id).reduce((s, x) => s + (x.product_count || 0), 0);
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="دسته‌بندی‌ها" icon="layers" subtitle={`${faDigits(roots.length)} دستهٔ اصلی — هر دسته را باز کنید تا محصولات آن را با فیلتر و مرتب‌سازی ببینید.`} />
      {roots.length === 0 ? (
        <EmptyState icon="layers" title="هنوز دسته‌بندی‌ای منتشر نشده" action={<Link href="/products" className="btn-primary">همه محصولات</Link>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {roots.map((c, i) => (
            <Reveal key={c.id} delay={(i % 3) * 80} className="h-full">
              <div className="card card-hover group flex h-full flex-col p-5">
                <Link href={`/category/${c.slug}`} className="flex items-center gap-4">
                  <span className="clay-icon h-14 w-14 shrink-0 bg-gradient-to-br from-brand-50 to-brand-100 text-2xl transition group-hover:scale-110 group-hover:-rotate-6"><CatIcon icon={c.icon} name={c.name} /></span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-black">{c.name}</h2>
                    <p className="text-xs text-ink-400">{faDigits(total(c))} محصول</p>
                  </div>
                  <Icon name="chevron" className="h-5 w-5 text-ink-300 transition group-hover:-translate-x-1 group-hover:text-brand-600" />
                </Link>
                {c.description && <p className="mt-3 line-clamp-2 text-sm leading-7 text-ink-500">{c.description}</p>}
                {children(c.id).length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5 border-t-2 border-dashed border-ink-100 pt-4">
                    {children(c.id).map((s) => (
                      <Link key={s.id} href={`/category/${s.slug}`} className="chip bg-ink-50 text-ink-600 transition hover:bg-brand-50 hover:text-brand-700">{s.name} <span className="text-ink-400">{faDigits(s.product_count || 0)}</span></Link>
                    ))}
                  </div>
                )}
              </div>
            </Reveal>
          ))}
        </div>
      )}
    </div>
  );
}
