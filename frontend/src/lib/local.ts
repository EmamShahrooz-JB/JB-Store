"use client";
// Device-local lists (compare tray, recently viewed). Only product IDs are stored; prices/stock are always
// re-fetched live from the API, so nothing stale or user-sensitive lives in localStorage.
import { useCallback, useEffect, useState } from "react";

const EVT = "jb-local-list";
export const COMPARE_KEY = "jb_compare";
export const RECENT_KEY = "jb_recent";
export const COMPARE_MAX = 4;
export const RECENT_MAX = 24;

export function readIds(key: string): number[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v.filter((x) => Number.isInteger(x) && x > 0) : [];
  } catch {
    return [];
  }
}

function write(key: string, ids: number[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch { /* quota / private mode */ }
  window.dispatchEvent(new CustomEvent(EVT, { detail: key }));
}

export function pushRecent(id: number) {
  write(RECENT_KEY, [id, ...readIds(RECENT_KEY).filter((x) => x !== id)].slice(0, RECENT_MAX));
}

/** Returns false when the compare tray is already full. */
export function toggleCompare(id: number): "added" | "removed" | "full" {
  const ids = readIds(COMPARE_KEY);
  if (ids.includes(id)) { write(COMPARE_KEY, ids.filter((x) => x !== id)); return "removed"; }
  if (ids.length >= COMPARE_MAX) return "full";
  write(COMPARE_KEY, [...ids, id]);
  return "added";
}

export function setIds(key: string, ids: number[]) { write(key, ids); }

/** Reactive list; `ready` is false during SSR/first paint so pages can show a skeleton instead of a flash of "empty". */
export function useLocalIds(key: string) {
  const [ids, setState] = useState<number[]>([]);
  const [ready, setReady] = useState(false);
  const sync = useCallback(() => { setState(readIds(key)); setReady(true); }, [key]);
  useEffect(() => {
    sync();
    const on = (e: Event) => { if (!(e instanceof CustomEvent) || e.detail === key) sync(); };
    const onStorage = (e: StorageEvent) => { if (e.key === key) sync(); };
    window.addEventListener(EVT, on);
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener(EVT, on); window.removeEventListener("storage", onStorage); };
  }, [key, sync]);
  return { ids, ready };
}
