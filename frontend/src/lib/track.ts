"use client";
// Aggregate, anonymous behaviour signals (no personal data). Fire-and-forget; never blocks the UI.
type TrackEvent = { type: "product_view" | "blog_view"; id: number } | { type: "search"; q: string; results: number };

const sent = new Set<string>();

export function track(ev: TrackEvent) {
  if (typeof window === "undefined") return;
  const key = ev.type === "search" ? `s:${ev.q}` : `${ev.type}:${ev.id}`;
  if (sent.has(key)) return; // once per page-life; the server also de-duplicates per visitor/hour
  sent.add(key);
  const body = JSON.stringify(ev);
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/v1/track", new Blob([body], { type: "application/json" }));
      return;
    }
  } catch { /* fall through */ }
  fetch("/api/v1/track", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
}
