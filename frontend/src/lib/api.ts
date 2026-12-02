"use client";
// Thin client for the central JB-Store API. Same-origin; cookies carry the session, CSRF uses double-submit.

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number, public details?: unknown) {
    super(message);
  }
}

export type Meta = { page: number; page_size: number; total: number; pages: number; [k: string]: unknown };

function csrfToken(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const m = document.cookie.match(/(?:^|;\s*)jb_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : undefined;
}

type Opts = { method?: string; body?: unknown; form?: FormData; headers?: Record<string, string>; signal?: AbortSignal };

export async function request<T = unknown>(path: string, opts: Opts = {}): Promise<{ data: T; meta?: Meta }> {
  const method = opts.method || (opts.body !== undefined || opts.form ? "POST" : "GET");
  const headers: Record<string, string> = { Accept: "application/json", ...(opts.headers || {}) };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  if (method !== "GET") {
    const t = csrfToken();
    if (t) headers["X-CSRF-Token"] = t;
  }
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { method, headers, body, credentials: "same-origin", signal: opts.signal, cache: "no-store" });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError("network", "ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید.", 0);
  }
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok || !json || json.ok === false) {
    const err = json?.error || {};
    throw new ApiError(err.code || "http_" + res.status, err.message || "خطای غیرمنتظره رخ داد.", res.status, err.details);
  }
  return { data: json.data as T, meta: json.meta };
}

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  return (await request<T>(path, opts)).data;
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID().replace(/-/g, "");
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}
