/** Server-safe campaign helpers (no "use client"), shared by server pages, client widgets and the admin. */
/** Campaign accent → gradient classes (kept in one place so admin "accent" values map to the design system). */
export const ACCENTS: Record<string, { bg: string; chip: string; ring: string; label: string }> = {
  brand: { bg: "from-brand-500 to-brand-800", chip: "bg-brand-50 text-brand-700", ring: "ring-brand-200", label: "بنفش" },
  violet: { bg: "from-brand-400 via-bubble-500 to-brand-700", chip: "bg-brand-50 text-brand-700", ring: "ring-brand-200", label: "بنفش‌صورتی" },
  mint: { bg: "from-mint-500 to-mint-600", chip: "bg-mint-100 text-mint-600", ring: "ring-mint-100", label: "سبز" },
  amber: { bg: "from-sun-400 to-sun-600", chip: "bg-sun-100 text-sun-700", ring: "ring-sun-100", label: "نارنجی" },
  rose: { bg: "from-bubble-500 to-danger-600", chip: "bg-danger-50 text-danger-600", ring: "ring-danger-50", label: "قرمز" },
};
export const accentOf = (a: string | null | undefined) => ACCENTS[a || "brand"] || ACCENTS.brand;
