// Absolute site origin for canonical URLs, sitemap and Schema.org (server-side; set SITE_URL in production).
export function siteOrigin(): string {
  try {
    return new URL(process.env.SITE_URL || "http://localhost:3000").origin;
  } catch {
    return "http://localhost:3000";
  }
}
export const abs = (path: string) => (path.startsWith("http") ? path : siteOrigin() + (path.startsWith("/") ? path : "/" + path));
