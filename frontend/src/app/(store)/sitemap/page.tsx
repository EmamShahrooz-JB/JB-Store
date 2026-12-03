import Link from "next/link";
import { PageTitle } from "@/components/PageTitle";
import { STATIC_PAGES, catalogIndex } from "@/lib/catalogIndex";
import { faDigits } from "@/lib/format";
import { serverGet } from "@/lib/server";
import type { BlogCategory } from "@/lib/types";

export const metadata = { title: "نقشهٔ سایت", description: "فهرست همهٔ صفحات، دسته‌بندی‌ها و محصولات جی‌بی استور.", alternates: { canonical: "/sitemap" } };
export const revalidate = 600;

export default async function SitemapPage() {
  const [{ categories, products }, blogCats] = await Promise.all([catalogIndex(), serverGet<BlogCategory[]>("/blog/categories", 600)]);
  const groups = Array.from(new Set(STATIC_PAGES.map((p) => p.group)));
  const account: [string, string][] = [["/login", "ورود / ثبت‌نام"], ["/account", "پیشخوان حساب"], ["/account/orders", "سفارش‌های من"], ["/account/refunds", "بازگشت وجه"], ["/account/coupons", "کدهای تخفیف من"], ["/account/wishlist", "علاقه‌مندی‌ها"],
    ["/account/alerts", "اطلاع‌رسانی موجودی"], ["/account/wallet", "کیف پول"], ["/account/club", "باشگاه مشتریان"], ["/account/tickets", "تیکت‌های پشتیبانی"],
    ["/account/notifications", "اعلان‌ها"], ["/account/affiliate", "همکاری در فروش"], ["/account/security", "امنیت حساب"], ["/cart", "سبد خرید"], ["/compare", "مقایسهٔ محصولات"], ["/recently-viewed", "بازدیدهای اخیر"], ["/feedback?type=bug", "گزارش مشکل"]];
  const byCat = new Map<string, typeof products>();
  for (const p of products) {
    const k = p.category?.name || "سایر";
    byCat.set(k, [...(byCat.get(k) || []), p]);
  }
  const box = "card p-6";
  const h = "mb-3 text-base font-black text-ink-900";
  const lk = "inline-block py-1 text-sm text-ink-600 transition hover:-translate-x-0.5 hover:text-brand-600";
  return (
    <div className="mx-auto max-w-7xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="نقشهٔ سایت" icon="map" subtitle={`${faDigits(categories.length)} دسته‌بندی و ${faDigits(products.length)} محصول منتشرشده.`} />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {groups.map((g) => (
          <section key={g} className={box}><h2 className={h}>{g}</h2>
            <ul>{STATIC_PAGES.filter((p) => p.group === g).map((p) => <li key={p.path}><Link className={lk} href={p.path}>{p.label}</Link></li>)}</ul>
          </section>
        ))}
        <section className={`${box} md:col-span-2`}><h2 className={h}>حساب کاربری و خرید</h2>
          <ul className="columns-2">{account.map(([href, l]) => <li key={href}><Link className={lk} href={href}>{l}</Link></li>)}</ul>
        </section>
        <section className={box}><h2 className={h}>دسته‌های مجله</h2>
          <ul>{(blogCats?.data || []).map((c) => <li key={c.id}><Link className={lk} href={`/blog/category/${encodeURIComponent(c.slug)}`}>{c.name}</Link></li>)}</ul>
        </section>
        <section className={`${box} md:col-span-2 lg:col-span-1`}><h2 className={h}>دسته‌بندی‌ها</h2>
          <ul className="columns-2">{categories.map((c) => <li key={c.id}><Link className={lk} href={`/category/${c.slug}`}>{c.name}</Link></li>)}</ul>
        </section>
      </div>
      {byCat.size > 0 && (
        <section className={`${box} mt-4`}>
          <h2 className={h}>محصولات</h2>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {Array.from(byCat.entries()).map(([cat, ps]) => (
              <div key={cat}><h3 className="mb-1 text-sm font-black text-brand-700">{cat}</h3>
                <ul>{ps.map((p) => <li key={p.id}><Link className={lk} href={`/product/${p.slug}`}>{p.title}</Link></li>)}</ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
