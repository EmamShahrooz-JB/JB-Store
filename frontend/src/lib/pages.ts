/** Content-page catalogue: groups, icons and short descriptions (texts themselves come from GET /pages). */
export type PageKey =
  | "about" | "faq" | "guide" | "delivery" | "returns" | "warranty" | "payment-methods" | "cancellation"
  | "terms" | "terms-of-sale" | "privacy" | "cookies" | "disputes" | "trust";

export type PageInfo = { key: PageKey; label: string; icon: string; desc: string; group: "help" | "legal" | "about" };

export const PAGE_INFO: PageInfo[] = [
  { key: "guide", label: "راهنمای خرید", icon: "map", desc: "از انتخاب محصول تا تحویل، قدم‌به‌قدم", group: "help" },
  { key: "faq", label: "سؤالات متداول", icon: "question", desc: "پاسخ سریع پرتکرارترین پرسش‌ها", group: "help" },
  { key: "delivery", label: "ارسال و تحویل", icon: "truck", desc: "روش، زمان و قوانین تحویل دیجیتال", group: "help" },
  { key: "payment-methods", label: "روش‌های پرداخت", icon: "payments", desc: "درگاه بانکی، کیف پول و گیفت‌کارت", group: "help" },
  { key: "returns", label: "بازگشت و بازپرداخت", icon: "refund", desc: "شرایط مرجوعی و نحوهٔ بازگشت وجه", group: "help" },
  { key: "warranty", label: "ضمانت و گارانتی", icon: "shield", desc: "ضمانت اصالت، تحویل و سلامت کد", group: "help" },
  { key: "cancellation", label: "لغو سفارش", icon: "x", desc: "چه زمانی و چگونه سفارش لغو می‌شود", group: "help" },
  { key: "terms", label: "قوانین و مقررات", icon: "file", desc: "شرایط استفاده از فروشگاه", group: "legal" },
  { key: "terms-of-sale", label: "شرایط خرید و فروش", icon: "cart", desc: "قیمت، انعقاد قرارداد و تعهدات طرفین", group: "legal" },
  { key: "privacy", label: "حریم خصوصی", icon: "lock", desc: "چه اطلاعاتی نگه می‌داریم و چرا", group: "legal" },
  { key: "cookies", label: "سیاست کوکی‌ها", icon: "cookie", desc: "کوکی‌های ضروری و حافظهٔ مرورگر", group: "legal" },
  { key: "disputes", label: "رسیدگی به شکایات", icon: "chat", desc: "مراحل رسیدگی به اختلاف", group: "legal" },
  { key: "trust", label: "مجوزها و نمادها", icon: "badge", desc: "نمادهای اعتماد و امنیت پرداخت", group: "legal" },
  { key: "about", label: "درباره ما", icon: "about", desc: "JB Store را بیشتر بشناسید", group: "about" },
];

export const PAGE_KEYS = PAGE_INFO.map((p) => p.key);
export const pageInfo = (k: string) => PAGE_INFO.find((p) => p.key === k);
export const HELP_PAGES = PAGE_INFO.filter((p) => p.group === "help");
export const LEGAL_PAGES = PAGE_INFO.filter((p) => p.group === "legal");

export type ContentPage = { key: string; title: string; body: string };
export type Trust = {
  enamad_link?: string; enamad_image?: string; samandehi_link?: string; samandehi_image?: string;
  zarinpal_link?: string; business_name?: string; registration_no?: string;
};

/** FAQ body → [{q, a}] (block: first line question, rest answer). */
export function faqItems(body: string): { q: string; a: string }[] {
  return (body || "").replace(/\r/g, "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const [q, ...rest] = b.split("\n");
    return { q: q.trim(), a: rest.join(" ").trim() };
  }).filter((x) => x.q && x.a);
}

/** Normalise Persian/Arabic variants + digits for client-side search. */
export function norm(s: string): string {
  return (s || "").toLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u064b-\u065f\u0670]/g, "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/\u200c/g, " ").replace(/\s+/g, " ").trim();
}
