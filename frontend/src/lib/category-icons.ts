import { ICON_ALIASES, MATERIAL_SYMBOLS } from "./material-symbols.generated";

/** Category glyphs must remain meaningful even when older records contain emoji. */
export function categoryIcon(icon: string | null | undefined, name: string): string {
  const normalized = name.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, " ").toLowerCase();
  const rules: [RegExp, string][] = [
    [/بازی|گیم|پلی.?استیشن|ایکس.?باکس|استیم|game|gaming|steam|xbox|playstation/, "gaming"],
    [/موسیقی|موزیک|اسپاتیفای|music|spotify|audio/, "music"],
    [/فیلم|سریال|نتفلیکس|ویدیو|سینما|netflix|youtube|video|movie/, "video"],
    [/هوش مصنوعی|chatgpt|openai|\bai\b/, "sparkle"],
    [/امنیت|آنتی.?ویروس|antivirus|security/, "security"],
    [/آموزش|دوره|دانش|education|course|school/, "education"],
    [/ابر|هاست|سرور|cloud|host|server/, "cloud"],
    [/نرم.?افزار|اپلیکیشن|لایسنس|software|license|apps|adobe|microsoft|office|canva|figma/, "software"],
    [/موبایل|شارژ|سیم.?کارت|mobile|phone/, "mobile"],
    [/گیفت|هدیه|gift/, "gift"],
    [/پرداخت|ارزی|مالی|payment|finance/, "payments"],
    [/گفتگو|پیام.?رسان|discord|chat/, "chat"],
    [/اشتراک|subscription/, "refresh"],
  ];
  for (const [pattern, symbol] of rules) if (pattern.test(normalized)) return symbol;
  const emoji: Record<string, string> = { "🎮": "gaming", "🎵": "music", "🎧": "music", "🎬": "video", "🎁": "gift", "☁️": "cloud", "📚": "education", "🤖": "sparkle", "📱": "mobile", "💻": "software", "🛡️": "security" };
  if (icon && Object.prototype.hasOwnProperty.call(emoji, icon)) return emoji[icon];
  if (icon && (Object.prototype.hasOwnProperty.call(ICON_ALIASES, icon) || Object.prototype.hasOwnProperty.call(MATERIAL_SYMBOLS, icon))) return icon;
  return "category";
}
