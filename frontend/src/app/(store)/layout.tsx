import { Footer } from "@/components/Footer";
import { Header, MobileTabBar } from "@/components/Header";
import { serverGet } from "@/lib/server";
import type { Category } from "@/lib/types";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [cats, home] = await Promise.all([
    serverGet<Category[]>("/categories", 60),
    serverGet<{ bots: { telegram: string | null; bale: string | null } }>("/home", 60),
  ]);
  return (
    <>
      <Header categories={(cats?.data || []).filter((c) => !c.parent_id)} />
      <main className="min-h-[60vh]">{children}</main>
      <Footer bots={home?.data.bots} />
      <MobileTabBar />
    </>
  );
}
