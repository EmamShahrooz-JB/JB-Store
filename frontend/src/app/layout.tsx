import "@fontsource-variable/vazirmatn";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { ClayEffects } from "@/components/ClayEffects";
import { ConnectionBanner } from "@/components/ConnectionBanner";
import { VpnNotice } from "@/components/VpnNotice";
import { Providers } from "@/components/providers";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";

function siteUrl(): URL {
  try { return new URL(process.env.SITE_URL || "http://localhost:3000"); } catch { return new URL("http://localhost:3000"); }
}

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: { default: "جی‌بی استور | خرید محصولات و خدمات دیجیتال", template: "%s | جی‌بی استور" },
  description: "خرید گیفت‌کارت، اشتراک نرم‌افزار و خدمات دیجیتال با قیمت تومانی، پرداخت امن و تحویل سریع.",
  applicationName: "JB Store",
  openGraph: { siteName: "جی‌بی استور", locale: "fa_IR", type: "website" },
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#6542f5" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0a1f" },
  ],
  width: "device-width",
  initialScale: 1,
};
export const dynamic = "force-dynamic";

// Root shell only. The storefront chrome lives in (store)/layout.tsx; the admin console has its own shell.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        {/* Applies the saved/OS theme before first paint (no flash). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-screen font-sans">
        <a href="#main" className="skip-link">پرش به محتوای اصلی</a>
        <ClayEffects />
        <Providers>{children}<ConnectionBanner /><VpnNotice /></Providers>
      </body>
    </html>
  );
}
