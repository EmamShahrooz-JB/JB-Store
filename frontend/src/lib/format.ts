// Display-only helpers. No financial arithmetic happens on the client: amounts arrive as integer strings.
const FA = "۰۱۲۳۴۵۶۷۸۹";

export function faDigits(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return String(v).replace(/[0-9]/g, (d) => FA[Number(d)]);
}

export function toLatinDigits(v: string): string {
  return v.replace(/[۰-۹]/g, (d) => String(FA.indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

/** Group an integer string with Persian thousands separators without converting to Number. */
export function groupDigits(raw: string | number): string {
  const s = String(raw);
  const neg = s.startsWith("-");
  const digits = (neg ? s.slice(1) : s).split(".")[0];
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
  return (neg ? "−" : "") + faDigits(grouped);
}

export function toman(v: string | number | null | undefined, unit = true): string {
  if (v === null || v === undefined || v === "") return "—";
  return groupDigits(v) + (unit ? " تومان" : "");
}

const dateFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", year: "numeric", month: "long", day: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  timeZone: "Asia/Tehran", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
});

export function faDate(iso?: string | null): string {
  return iso ? dateFmt.format(new Date(iso)) : "—";
}

export function faDateTime(iso?: string | null): string {
  return iso ? dateTimeFmt.format(new Date(iso)) : "—";
}

export function timeAgo(iso?: string | null): string {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "لحظاتی پیش";
  if (s < 3600) return `${faDigits(Math.floor(s / 60))} دقیقه پیش`;
  if (s < 86400) return `${faDigits(Math.floor(s / 3600))} ساعت پیش`;
  if (s < 86400 * 30) return `${faDigits(Math.floor(s / 86400))} روز پیش`;
  return faDate(iso);
}

export function maskPhone(p?: string | null): string {
  if (!p) return "";
  // "۰" (Persian zero) looks like a dot, so mask with asterisks instead of bullets.
  return faDigits(p.slice(0, 4)) + " **** " + faDigits(p.slice(-4)); // render inside an LTR element
}

/** Percent for display: trims trailing zeros of Numeric strings ("5.000000" → "۵", "1.50" → "۱٫۵"). */
export function percent(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return faDigits(String(v));
  const s = String(Math.round(n * 100) / 100);
  return faDigits(s.replace(".", "٫"));
}

const dayMonthFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", month: "short", day: "numeric" });
/** "۱۰ آذر" — for chart axes. Accepts ISO datetime or YYYY-MM-DD (interpreted at Tehran noon). */
export function faDayMonth(v: string): string {
  return dayMonthFmt.format(new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + "T12:00:00+03:30" : v));
}
