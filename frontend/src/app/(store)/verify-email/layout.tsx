import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "تأیید ایمیل | جی‌بی استور",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function VerificationLayout({ children }: { children: React.ReactNode }) {
  return children;
}
