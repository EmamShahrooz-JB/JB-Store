// Persian labels shared across the admin console (display only).
export const ORDER_STATUS: [string, string][] = [
  ["pending_payment", "در انتظار پرداخت"], ["paid", "پرداخت‌شده"], ["processing", "در حال پردازش"],
  ["submitted_to_provider", "ارسال به تأمین‌کننده"], ["completed", "تکمیل‌شده"], ["failed", "ناموفق"],
  ["cancelled", "لغوشده"], ["refund_pending", "در انتظار بازپرداخت"], ["refunded", "بازپرداخت‌شده"],
];
export const ORDER_STATUS_FA: Record<string, string> = Object.fromEntries(ORDER_STATUS);
export const CHANNEL_FA: Record<string, string> = { web: "وب‌سایت", telegram: "تلگرام", bale: "بله" };
export const PAY_METHOD_FA: Record<string, string> = { wallet: "کیف پول", zarinpal: "زرین‌پال" };
export const PAY_STATUS_FA: Record<string, string> = { pending: "در انتظار", succeeded: "موفق", failed: "ناموفق", cancelled: "لغو", expired: "منقضی" };
export const ITEM_STATUS_FA: Record<string, string> = {
  pending: "در انتظار", processing: "در حال انجام", submitted: "ارسال‌شده", delivered: "تحویل‌شده", completed: "تحویل‌شده", failed: "ناموفق", refunded: "بازپرداخت",
};
export const TICKET_STATUS: [string, string][] = [["open", "باز"], ["waiting", "در انتظار پاسخ پشتیبانی"], ["answered", "پاسخ داده شد"], ["closed", "بسته"]];
export const TICKET_STATUS_FA: Record<string, string> = Object.fromEntries(TICKET_STATUS);
export const PRIORITY: [string, string][] = [["low", "کم"], ["normal", "معمولی"], ["high", "زیاد"], ["urgent", "فوری"]];
export const PRIORITY_FA: Record<string, string> = Object.fromEntries(PRIORITY);
export const TICKET_CATEGORY_FA: Record<string, string> = { general: "عمومی", order: "سفارش", payment: "پرداخت", account: "حساب کاربری", technical: "فنی" };
export const ACTOR_FA: Record<string, string> = { system: "سیستم", admin: "مدیر", user: "کاربر", worker: "پردازشگر", provider: "تأمین‌کننده", gateway: "درگاه", payment: "درگاه پرداخت", bot: "ربات" };
export const TX_TYPE_FA: Record<string, string> = {
  topup: "شارژ", purchase: "خرید", refund: "بازپرداخت", adjustment: "اصلاح مدیریتی", giftcard: "گیفت کارت", commission: "کمیسیون",
  payout: "تسویه", reversal: "برگشت",
};
export const USER_STATUS_FA: Record<string, string> = { active: "فعال", blocked: "مسدود", merged: "ادغام‌شده" };
