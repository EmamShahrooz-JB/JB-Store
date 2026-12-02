/** Console navigation — single source for the sidebar, breadcrumbs, page-header icons and the command palette. */
export type BadgeKey = "orders_active" | "orders_failed" | "tickets_waiting" | "payouts_requested" | "reviews_pending" | "questions_pending";
export type Badges = Partial<Record<BadgeKey, number>>;

export type NavItem = {
  path: string;
  label: string;
  icon: string;
  perm?: string[];
  /** Counter shown next to the item (from GET /admin/badges). */
  badge?: { key: BadgeKey; tone: "brand" | "sun" | "danger"; hint: string }[];
  /** Extra words the command palette matches on. */
  keywords?: string;
};
export type NavGroup = { group: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  { group: "", items: [{ path: "", label: "داشبورد", icon: "chart", perm: ["dashboard.view"], keywords: "خانه آمار" }] },
  { group: "فروش", items: [
    { path: "/orders", label: "سفارش‌ها", icon: "cart", perm: ["orders.view"], keywords: "سفارش خرید",
      badge: [{ key: "orders_failed", tone: "danger", hint: "سفارش ناموفق" }, { key: "orders_active", tone: "sun", hint: "سفارش در جریان" }] },
    { path: "/tickets", label: "تیکت‌ها", icon: "ticket", perm: ["tickets.manage"], keywords: "پشتیبانی پیام",
      badge: [{ key: "tickets_waiting", tone: "brand", hint: "تیکت در انتظار پاسخ" }] },
    { path: "/users", label: "کاربران", icon: "users", perm: ["users.view"], keywords: "مشتری کارمند" },
  ] },
  { group: "کاتالوگ", items: [
    { path: "/products", label: "محصولات", icon: "box", perm: ["products.manage"], keywords: "کالا قیمت" },
    { path: "/categories", label: "دسته‌بندی‌ها", icon: "layers", perm: ["products.manage"], keywords: "دسته" },
    { path: "/providers", label: "تأمین‌کنندگان", icon: "server", perm: ["providers.manage"], keywords: "irmarket api" },
    { path: "/reviews", label: "نظرات و امتیازها", icon: "star", perm: ["reviews.manage"], keywords: "نظر دیدگاه امتیاز ستاره",
      badge: [{ key: "reviews_pending", tone: "sun", hint: "نظر در انتظار بررسی" }] },
    { path: "/questions", label: "پرسش و پاسخ", icon: "question", perm: ["reviews.manage"], keywords: "سوال پرسش پاسخ",
      badge: [{ key: "questions_pending", tone: "brand", hint: "پرسش بی‌پاسخ" }] },
  ] },
  { group: "مالی و بازاریابی", items: [
    { path: "/finance", label: "گزارش‌های مالی", icon: "coin", perm: ["finance.view"], keywords: "مالی گزارش دفتر کل پرداخت" },
    { path: "/coupons", label: "کدهای تخفیف", icon: "percent", perm: ["coupons.manage"], keywords: "کوپن تخفیف" },
    { path: "/giftcards", label: "گیفت کارت", icon: "gift", perm: ["coupons.manage"], keywords: "کارت هدیه" },
    { path: "/affiliates", label: "همکاری در فروش", icon: "share", perm: ["affiliates.manage"], keywords: "همکار کمیسیون تسویه",
      badge: [{ key: "payouts_requested", tone: "sun", hint: "درخواست تسویه" }] },
  ] },
  { group: "محتوا", items: [
    { path: "/blog", label: "مجله و وبلاگ", icon: "edit", perm: ["content.manage"], keywords: "وبلاگ مقاله مطلب مجله نویسنده" },
    { path: "/content", label: "صفحات، بنرها و نمادها", icon: "file", perm: ["settings.manage"], keywords: "بنر صفحه درباره تماس قوانین راهنما اینماد نماد" },
  ] },
  { group: "سیستم", items: [
    { path: "/settings", label: "تنظیمات و نرخ ارز", icon: "cog", perm: ["settings.manage"], keywords: "تنظیم دلار نرخ ارز سود" },
    { path: "/audit", label: "لاگ ممیزی", icon: "list", perm: ["audit.view"], keywords: "لاگ رویداد" },
    { path: "/security", label: "امنیت حساب من", icon: "shield", keywords: "رمز دومرحله‌ای نشست" },
  ] },
];

/** Nav entry (and its group) that owns `pathname`; longest matching prefix wins. */
export function navFor(base: string, pathname: string): { group: string; item: NavItem; exact: boolean } | null {
  const rel = pathname.startsWith(base) ? pathname.slice(base.length).replace(/\/$/, "") : pathname;
  let best: { group: string; item: NavItem; exact: boolean } | null = null;
  for (const g of NAV) {
    for (const item of g.items) {
      const hit = item.path === "" ? rel === "" : rel === item.path || rel.startsWith(item.path + "/");
      if (hit && (!best || item.path.length > best.item.path.length)) best = { group: g.group, item, exact: rel === item.path };
    }
  }
  return best;
}
