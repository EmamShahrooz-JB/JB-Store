import type { Metadata } from "next";
import { LogoStudio } from "@/components/brand/LogoStudio";

export const metadata: Metadata = {
  title: "استودیوی لوگو",
  description: "لوگوی جی‌بی استور با بافت مخملی سه‌بعدی و تعاملی؛ تجربه‌ای تازه از نشان ما، همراه با دریافت لوگوی اصلی.",
  alternates: { canonical: "/logo" },
  openGraph: {
    title: "نشان جی‌بی استور؛ حسی تازه",
    description: "لوگوی جی‌بی استور با بافت نرم، زنده و تعاملی.",
    images: [{ url: "/brand/jb-store-logo-512.png", width: 512, height: 512, alt: "لوگوی جی‌بی استور" }],
  },
};

export default function LogoPage() {
  return <LogoStudio />;
}
