import type { MetadataRoute } from "next";
import { STATIC_PAGES, catalogIndex } from "@/lib/catalogIndex";
import { serverGet } from "@/lib/server";
import { abs } from "@/lib/site";

// Build time has no API process (the Render build only runs `next build`), so a
// prerendered sitemap would be frozen with static pages only. Generate it on
// request instead; the individual reads below are still cached by the data cache.
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [{ categories, products }, posts, blogCats, brands, campaigns] = await Promise.all([
    catalogIndex(),
    serverGet<{ slug: string; updated_at: string }[]>("/blog/sitemap", 600),
    serverGet<{ slug: string; post_count: number }[]>("/blog/categories", 600),
    serverGet<{ slug: string; product_count?: number }[]>("/brands", 600),
    serverGet<{ slug: string; state: string }[]>("/campaigns", 600),
  ]);
  const now = new Date();
  return [
    ...STATIC_PAGES.map((p) => ({ url: abs(p.path), lastModified: now, changeFrequency: "daily" as const, priority: p.path === "/" ? 1 : 0.6 })),
    ...categories.map((c) => ({ url: abs(`/category/${c.slug}`), lastModified: now, changeFrequency: "daily" as const, priority: 0.7 })),
    ...products.map((p) => ({ url: abs(`/product/${p.slug}`), lastModified: now, changeFrequency: "daily" as const, priority: 0.8,
      images: p.image_url ? [abs(p.image_url)] : undefined })),
    ...(brands?.data || []).filter((b) => (b.product_count ?? 1) > 0).map((b) => ({ url: abs(`/brand/${encodeURIComponent(b.slug)}`), lastModified: now, changeFrequency: "weekly" as const, priority: 0.6 })),
    ...(campaigns?.data || []).map((c) => ({ url: abs(`/campaigns/${encodeURIComponent(c.slug)}`), lastModified: now, changeFrequency: "daily" as const, priority: 0.7 })),
    ...(blogCats?.data || []).filter((c) => c.post_count > 0).map((c) => ({ url: abs(`/blog/category/${encodeURIComponent(c.slug)}`), lastModified: now, changeFrequency: "weekly" as const, priority: 0.5 })),
    ...(posts?.data || []).map((p) => ({ url: abs(`/blog/${encodeURIComponent(p.slug)}`), lastModified: new Date(p.updated_at), changeFrequency: "monthly" as const, priority: 0.6 })),
  ];
}
