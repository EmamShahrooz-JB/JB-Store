"use client";
import { useEffect } from "react";
import { track } from "@/lib/track";

/** Counts a view from the browser (SSR/ISR-cached pages can't count views on the server). */
export function TrackView({ type, id }: { type: "product_view" | "blog_view"; id: number }) {
  useEffect(() => { track({ type, id }); }, [type, id]);
  return null;
}
