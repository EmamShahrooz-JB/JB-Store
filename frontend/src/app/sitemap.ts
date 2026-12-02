import type { MetadataRoute } from "next";
import { STATIC_PAGES, catalogIndex } from "@/lib/catalogIndex";
import { abs } from "@/lib/site";

export const revalidate = 600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { categories, products } = await catalogIndex();
  const now = new Date();
  return [
    ...STATIC_PAGES.map((p) => ({ url: abs(p.path), lastModified: now, changeFrequency: "daily" as const, priority: p.path === "/" ? 1 : 0.6 })),
    ...categories.map((c) => ({ url: abs(`/category/${c.slug}`), lastModified: now, changeFrequency: "daily" as const, priority: 0.7 })),
    ...products.map((p) => ({ url: abs(`/product/${p.slug}`), lastModified: now, changeFrequency: "daily" as const, priority: 0.8,
      images: p.image_url ? [abs(p.image_url)] : undefined })),
  ];
}
