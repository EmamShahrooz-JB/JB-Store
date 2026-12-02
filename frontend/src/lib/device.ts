/** Human-readable device label from a User-Agent string ("Chrome روی Windows"). */
export function deviceLabel(ua: string | null | undefined): string {
  if (!ua) return "دستگاه نامشخص";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS"
    : /Mac OS/.test(ua) ? "macOS" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg(A|iOS)?\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser\//.test(ua) ? "Samsung Internet"
    : /Firefox\/|FxiOS\//.test(ua) ? "Firefox" : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari"
    : /python|httpx|curl|okhttp/i.test(ua) ? "برنامه/اسکریپت" : "";
  return [br, os].filter(Boolean).join(" روی ") || "مرورگر ناشناخته";
}

export const isMobileUA = (ua: string | null | undefined) => !!ua && /Android|iPhone|iPad|iPod|Mobile/.test(ua);
