import type { MetadataRoute } from "next";
import { abs } from "@/lib/site";

// The admin console path is secret and intentionally NOT listed here (listing it would reveal it).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/account", "/cart", "/checkout", "/payment", "/login", "/register", "/api/", "/search", "/compare", "/recently-viewed"] }],
    sitemap: abs("/sitemap.xml"),
  };
}
