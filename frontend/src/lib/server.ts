import "server-only";
// Server-side reads of PUBLIC catalog data (SEO pages). Never forwards user cookies.
const BACKEND = process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000";

export async function serverGet<T>(path: string, revalidate = 30): Promise<{ data: T; meta?: any } | null> {
  try {
    const res = await fetch(`${BACKEND}/api/v1${path}`, { next: { revalidate }, headers: { Accept: "application/json" } });
    if (res.status === 404) return null;
    const json = await res.json();
    if (!json.ok) return null;
    return { data: json.data as T, meta: json.meta };
  } catch {
    return null;
  }
}
