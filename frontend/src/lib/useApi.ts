"use client";
import { useCallback, useEffect, useState } from "react";
import { request, type Meta } from "./api";

/** Minimal data hook: loads `path`, exposes reload. Pass null to skip. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [meta, setMeta] = useState<Meta | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    setError(null);
    try {
      const r = await request<T>(path);
      setData(r.data);
      setMeta(r.meta);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { data, meta, error, loading, reload: load, setData };
}
