import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AdminRoot } from "@/components/admin/AdminRoot";

export const metadata: Metadata = {
  title: { default: "کنسول مدیریت", template: "%s | کنسول مدیریت" },
  robots: { index: false, follow: false, nocache: true },
};

// Reached only via the proxy rewrite from /{ADMIN_PATH}; the header is set server-side by src/proxy.ts.
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const base = (await headers()).get("x-jb-admin-base");
  if (!base || !/^\/[A-Za-z0-9_-]{8,64}$/.test(base)) notFound();
  return <AdminRoot base={base}>{children}</AdminRoot>;
}
