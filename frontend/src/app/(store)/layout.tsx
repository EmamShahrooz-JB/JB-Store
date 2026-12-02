import { Footer } from "@/components/Footer";
import { Header, MobileTabBar } from "@/components/Header";
import { JsonLd } from "@/components/JsonLd";
import { abs } from "@/lib/site";
import { serverGet } from "@/lib/server";
import type { Category } from "@/lib/types";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [cats, home] = await Promise.all([
    serverGet<Category[]>("/categories", 60),
    serverGet<{ bots: { telegram: string | null; bale: string | null } }>("/home", 60),
  ]);
  return (
    <>
      <JsonLd data={[
        { "@context": "https://schema.org", "@type": "Organization", name: "JB Store", alternateName: "جی‌بی استور", url: abs("/"), logo: abs("/brand/jb-store-logo-512.png"),
          sameAs: [home?.data.bots.telegram, home?.data.bots.bale].filter(Boolean) },
        { "@context": "https://schema.org", "@type": "WebSite", name: "جی‌بی استور", url: abs("/"), inLanguage: "fa-IR",
          potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: abs("/search?q={search_term_string}") }, "query-input": "required name=search_term_string" } },
      ]} />
      <Header categories={(cats?.data || []).filter((c) => !c.parent_id)} />
      <main className="min-h-[60vh]">{children}</main>
      <Footer bots={home?.data.bots} />
      <MobileTabBar />
    </>
  );
}
