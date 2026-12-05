/** Console navigation — single source for the sidebar, breadcrumbs, page-header icons and the command palette. */
export type BadgeKey = "orders_active" | "orders_failed" | "refunds_pending" | "tickets_waiting" | "payouts_requested" | "reviews_pending" | "questions_pending";
export type Badges = Partial<Record<BadgeKey, number>>;

export type NavItem = {
  path: string;
  label: string;
  icon: string;
  perm?: string[];
  /** Visible when the admin has ANY of these (on top of `perm`, which requires all). */
  anyPerm?: string[];
  /** Counter shown next to the item (from GET /admin/badges). */
  badge?: { key: BadgeKey; tone: "brand" | "sun" | "danger"; hint: string }[];
  /** Extra words the command palette matches on. */
  keywords?: string;
};
export type NavGroup = { group: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  { group: "", items: [{ path: "", label: "داشبورد", icon: "dashboard", perm: ["dashboard.view"], keywords: "خانه آمار" }] },
  { group: "فروش", items: [
    { path: "/orders", label: "سفارش‌ها", icon: "orders", perm: ["orders.view"], keywords: "سفارش خرید",
      badge: [{ key: "orders_failed", tone: "danger", hint: "سفارش ناموفق" }, { key: "orders_active", tone: "sun", hint: "سفارش در جریان" }] },
    { path: "/refunds", label: "درخواست‌های بازپرداخت", icon: "refund", perm: ["orders.view"], keywords: "مرجوعی بازگشت وجه استرداد",
      badge: [{ key: "refunds_pending", tone: "sun", hint: "درخواست بازپرداخت در انتظار" }] },
    { path: "/payments", label: "پرداخت‌ها", icon: "payments", perm: ["finance.view"], keywords: "تراکنش درگاه زرین‌پال کد رهگیری" },
    { path: "/tickets", label: "تیکت‌ها", icon: "ticket", perm: ["tickets.manage"], keywords: "پشتیبانی پیام",
      badge: [{ key: "tickets_waiting", tone: "brand", hint: "تیکت در انتظار پاسخ" }] },
    { path: "/users", label: "کاربران", icon: "users", perm: ["users.view"], keywords: "مشتری کارمند" },
    { path: "/behavior", label: "رفتار کاربران", icon: "chart", perm: ["users.view"], keywords: "تحلیل قیف بازدید جستجو سبد رهاشده" },
  ] },
  { group: "کاتالوگ", items: [
    { path: "/products", label: "محصولات", icon: "products", perm: ["products.manage"], keywords: "کالا قیمت" },
    { path: "/categories", label: "دسته‌بندی‌ها", icon: "category", perm: ["products.manage"], keywords: "دسته" },
    { path: "/brands", label: "برندها", icon: "brands", perm: ["products.manage"], keywords: "برند سازنده" },
    { path: "/inventory", label: "موجودی انبار", icon: "inventory", perm: ["products.manage"], keywords: "موجودی انبار ناموجود کم" },
    { path: "/providers", label: "تأمین‌کنندگان", icon: "network", perm: ["providers.manage"], keywords: "irmarket api" },
    { path: "/reviews", label: "نظرات و امتیازها", icon: "star", perm: ["reviews.manage"], keywords: "نظر دیدگاه امتیاز ستاره",
      badge: [{ key: "reviews_pending", tone: "sun", hint: "نظر در انتظار بررسی" }] },
    { path: "/questions", label: "پرسش و پاسخ", icon: "question", perm: ["reviews.manage"], keywords: "سوال پرسش پاسخ",
      badge: [{ key: "questions_pending", tone: "brand", hint: "پرسش بی‌پاسخ" }] },
  ] },
  { group: "مالی و بازاریابی", items: [
    { path: "/finance", label: "گزارش‌های مالی", icon: "finance", perm: ["finance.view"], keywords: "مالی گزارش دفتر کل پرداخت" },
    { path: "/campaigns", label: "کمپین‌ها و جشنواره‌ها", icon: "campaign", perm: ["coupons.manage"], keywords: "جشنواره کمپین حراج" },
    { path: "/coupons", label: "کدهای تخفیف", icon: "percent", perm: ["coupons.manage"], keywords: "کوپن تخفیف" },
    { path: "/giftcards", label: "گیفت کارت", icon: "gift", perm: ["coupons.manage"], keywords: "کارت هدیه" },
    { path: "/affiliates", label: "همکاری در فروش", icon: "share", perm: ["affiliates.manage"], keywords: "همکار کمیسیون تسویه",
      badge: [{ key: "payouts_requested", tone: "sun", hint: "درخواست تسویه" }] },
    { path: "/broadcasts", label: "اعلان همگانی", icon: "campaign", perm: ["notifications.send"], keywords: "پیامک اعلان ارسال گروهی" },
  ] },
  { group: "محتوا", items: [
    { path: "/blog", label: "مجله و وبلاگ", icon: "blog", perm: ["content.manage"], keywords: "وبلاگ مقاله مطلب مجله نویسنده" },
    { path: "/navigation", label: "منوها و فوتر", icon: "list", perm: ["content.manage"], keywords: "منو فوتر لینک سربرگ" },
    { path: "/files", label: "مدیریت فایل‌ها", icon: "file", anyPerm: ["content.manage", "products.manage"], keywords: "فایل تصویر رسانه آپلود" },
    { path: "/content", label: "صفحات، بنرها و نمادها", icon: "file", perm: ["settings.manage"], keywords: "بنر صفحه درباره تماس قوانین راهنما اینماد نماد" },
  ] },
  { group: "سیستم", items: [
    { path: "/settings", label: "تنظیمات و نرخ ارز", icon: "cog", perm: ["settings.manage"], keywords: "تنظیم دلار نرخ ارز سود" },
    { path: "/audit", label: "لاگ ممیزی", icon: "audit", perm: ["audit.view"], keywords: "لاگ رویداد" },
    { path: "/security", label: "امنیت حساب من", icon: "security", keywords: "رمز دومرحله‌ای نشست" },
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
