// Admin-editable menus (GET /site/navigation). The fallback is only used when the API is unreachable at render time.
export type NavLink = { label: string; href: string; highlight?: boolean };
export type Navigation = { header_links: NavLink[]; footer_columns: { title: string; links: NavLink[] }[]; footer_tagline: string };

export const NAV_FALLBACK: Navigation = {
  header_links: [{ label: "پرفروش‌ها", href: "/best-sellers" }, { label: "حراج", href: "/sale", highlight: true }, { label: "مجله", href: "/blog" }, { label: "راهنما", href: "/help" }],
  footer_columns: [
    { title: "فروشگاه", links: [{ label: "دسته‌بندی‌ها", href: "/categories" }, { label: "حراج و تخفیف‌ها", href: "/sale" }, { label: "مجلهٔ JB", href: "/blog" }] },
    { title: "خدمات مشتریان", links: [{ label: "مرکز راهنما", href: "/help" }, { label: "پیگیری سفارش", href: "/track" }, { label: "تماس با ما", href: "/contact" }] },
    { title: "قوانین", links: [{ label: "قوانین و مقررات", href: "/terms" }, { label: "حریم خصوصی", href: "/privacy" }] },
  ],
  footer_tagline: "خرید گیفت‌کارت، اشتراک و خدمات دیجیتال با قیمت شفاف تومانی، پرداخت امن و تحویل سریع.",
};

export const isExternal = (href: string) => /^https:\/\//i.test(href);
