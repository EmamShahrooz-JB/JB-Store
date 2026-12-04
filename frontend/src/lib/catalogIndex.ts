import "server-only";
import { serverGet } from "./server";
import type { Category, ProductCard } from "./types";

/** All published categories + products (paged through the public API) for sitemaps. */
export async function catalogIndex(maxPages = 50): Promise<{ categories: Category[]; products: ProductCard[] }> {
  const categories = (await serverGet<Category[]>("/categories", 600))?.data || [];
  const products: ProductCard[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const r = await serverGet<ProductCard[]>(`/products?sort=newest&page_size=60&page=${page}`, 600);
    if (!r || !r.data.length) break;
    products.push(...r.data);
    if (page >= (r.meta?.pages ?? 1)) break;
  }
  return { categories, products };
}

export const STATIC_PAGES: { path: string; label: string; group: string }[] = [
  { path: "/", label: "صفحهٔ اصلی", group: "فروشگاه" },
  { path: "/products", label: "همه محصولات", group: "فروشگاه" },
  { path: "/categories", label: "دسته‌بندی‌ها", group: "فروشگاه" },
  { path: "/best-sellers", label: "پرفروش‌ترین‌ها", group: "فروشگاه" },
  { path: "/new", label: "تازه‌ها", group: "فروشگاه" },
  { path: "/sale", label: "حراج و تخفیف‌ها", group: "فروشگاه" },
  { path: "/offers", label: "پیشنهادهای ویژه", group: "فروشگاه" },
  { path: "/brands", label: "برندها", group: "فروشگاه" },
  { path: "/campaigns", label: "جشنواره‌ها و کمپین‌ها", group: "فروشگاه" },
  { path: "/coupons", label: "کدهای تخفیف", group: "فروشگاه" },
  { path: "/blog", label: "مجلهٔ JB", group: "مجله" },
  { path: "/help", label: "مرکز راهنما", group: "خدمات مشتریان" },
  { path: "/support/chat", label: "پشتیبانی آنلاین", group: "خدمات مشتریان" },
  { path: "/track", label: "پیگیری سفارش", group: "خدمات مشتریان" },
  { path: "/faq", label: "سؤالات متداول", group: "خدمات مشتریان" },
  { path: "/guide", label: "راهنمای خرید و ثبت سفارش", group: "خدمات مشتریان" },
  { path: "/delivery", label: "ارسال و تحویل", group: "خدمات مشتریان" },
  { path: "/payment-methods", label: "روش‌های پرداخت", group: "خدمات مشتریان" },
  { path: "/returns", label: "بازگشت و بازپرداخت", group: "خدمات مشتریان" },
  { path: "/warranty", label: "ضمانت و گارانتی", group: "خدمات مشتریان" },
  { path: "/cancellation", label: "لغو سفارش", group: "خدمات مشتریان" },
  { path: "/feedback", label: "شکایات و پیشنهادات", group: "خدمات مشتریان" },
  { path: "/contact", label: "تماس با ما", group: "خدمات مشتریان" },
  { path: "/about", label: "درباره ما", group: "جی‌بی استور" },
  { path: "/why-jb", label: "چرا JB Store", group: "جی‌بی استور" },
  { path: "/logo", label: "استودیوی لوگو", group: "جی‌بی استور" },
  { path: "/trust", label: "مجوزها و نمادهای اعتماد", group: "جی‌بی استور" },
  { path: "/terms", label: "قوانین و مقررات", group: "قوانین" },
  { path: "/terms-of-sale", label: "شرایط خرید و فروش", group: "قوانین" },
  { path: "/privacy", label: "حریم خصوصی", group: "قوانین" },
  { path: "/cookies", label: "سیاست کوکی‌ها", group: "قوانین" },
  { path: "/disputes", label: "رسیدگی به شکایات", group: "قوانین" },
];
