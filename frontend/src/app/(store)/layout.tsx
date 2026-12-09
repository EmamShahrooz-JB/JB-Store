import { CookieNotice } from "@/components/CookieNotice";
import { Footer } from "@/components/Footer";
import { Header, MobileTabBar } from "@/components/Header";
import { JsonLd } from "@/components/JsonLd";
import { MotionLayer } from "@/components/MotionLayer";
import { SiteGate, type SiteStatus } from "@/components/SiteGate";
import { abs } from "@/lib/site";
import { serverGet } from "@/lib/server";
import type { Category } from "@/lib/types";
import type { Navigation } from "@/lib/navigation";
import type { Trust } from "@/lib/pages";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [cats, home, status, trust, nav] = await Promise.all([
    serverGet<Category[]>("/categories", 60),
    serverGet<{ bots: { telegram: string | null; bale: string | null } }>("/home", 60),
    serverGet<SiteStatus>("/site/status", 15),
    serverGet<{ trust?: Trust }>("/pages/trust", 300),
    serverGet<Navigation>("/site/navigation", 60),
  ]);
  return (
    <>
      <JsonLd data={[
        { "@context": "https://schema.org", "@type": "Organization", name: "JB Store", alternateName: "جی‌بی استور", url: abs("/"), logo: abs("/brand/jb-store-logo-512.png"),
          sameAs: [home?.data.bots.telegram, home?.data.bots.bale].filter(Boolean) },
        { "@context": "https://schema.org", "@type": "WebSite", name: "جی‌بی استور", url: abs("/"), inLanguage: "fa-IR",
          potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: abs("/search?q={search_term_string}") }, "query-input": "required name=search_term_string" } },
      ]} />
      <SiteGate status={status?.data || null}>
        <Header categories={(cats?.data || []).filter((c) => !c.parent_id)} links={nav?.data.header_links} />
        <main id="main" tabIndex={-1} className="min-h-[60vh] outline-none">{children}</main>
        <Footer bots={home?.data.bots} trust={trust?.data.trust} nav={nav?.data} />
        <MobileTabBar />
        <MotionLayer />
        <CookieNotice />
      </SiteGate>
    </>
  );
}
