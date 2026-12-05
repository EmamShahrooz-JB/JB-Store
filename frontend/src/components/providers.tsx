"use client";
import { Icon } from "./Icon";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";

// ---------------------------------------------------------------- toasts
type Toast = { id: number; kind: "success" | "error" | "info"; text: string };
const ToastCtx = createContext<(kind: Toast["kind"], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

// ---------------------------------------------------------------- session
type SessionState = {
  user: User | null;
  loading: boolean;
  cartCount: number;
  unread: number;
  refresh: () => Promise<void>;
  refreshCart: () => Promise<void>;
  setUser: (u: User | null) => void;
  logout: () => Promise<void>;
};
const SessionCtx = createContext<SessionState | null>(null);
export function useSession() {
  const c = useContext(SessionCtx);
  if (!c) throw new Error("SessionProvider missing");
  return c;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const toast = useCallback((kind: Toast["kind"], text: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [cartCount, setCartCount] = useState(0);
  const [unread, setUnread] = useState(0);

  const refreshCart = useCallback(async () => {
    try {
      const c = await api<{ count: number }>("/cart");
      setCartCount(c.count);
    } catch {
      setCartCount(0);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const u = await api<User>("/users/me");
      setUser(u);
      refreshCart();
      fetch("/api/v1/notifications?page_size=1", { credentials: "same-origin" })
        .then((r) => r.json())
        .then((j) => setUnread(Number(j?.meta?.unread || 0)))
        .catch(() => {});
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setUser(null);
    } finally {
      setLoading(false);
    }
  }, [refreshCart]);

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      /* session may already be gone */
    }
    setUser(null);
    setCartCount(0);
    setUnread(0);
  }, []);

  useEffect(() => {
    refresh();
    // Affiliate referral: /?ref=CODE -> record click once, remember code for signup (30 days).
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref && /^[A-Za-z0-9_-]{3,20}$/.test(ref)) {
      fetch("/api/v1/affiliate/click", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify({ code: ref, landing: window.location.pathname }),
      }).then((r) => r.json()).then((j) => {
        if (j?.data?.valid) localStorage.setItem("jb_ref", JSON.stringify({ code: ref, exp: Date.now() + 30 * 86400000 }));
      }).catch(() => {});
    }
  }, [refresh]);

  const value = useMemo(
    () => ({ user, loading, cartCount, unread, refresh, refreshCart, setUser, logout }),
    [user, loading, cartCount, unread, refresh, refreshCart, logout],
  );

  return (
    <ToastCtx.Provider value={toast}>
      <SessionCtx.Provider value={value}>
        {children}
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[100] flex flex-col items-center gap-2 px-4 md:bottom-6" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id}
              className={`animate-pop pointer-events-auto flex max-w-md items-center gap-3 rounded-3xl px-4 py-3 text-sm font-bold shadow-[0_24px_36px_-16px_rgb(28_22_66/0.6),inset_0_2px_3px_rgb(255_255_255/0.3),inset_0_-4px_8px_rgb(0_0_0/0.25)] ${
                t.kind === "error" ? "on-dark bg-gradient-to-b from-danger-500 to-danger-solid text-white" : t.kind === "success" ? "on-dark bg-gradient-to-b from-night-700 to-night-900 text-white" : "bg-surface text-ink-800 ring-1 ring-ink-100"
              }`}>
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs ${t.kind === "error" ? "bg-white/25" : t.kind === "success" ? "bg-mint-500 text-night-900" : "bg-brand-100 text-brand-700"}`}><Icon name={t.kind === "error" ? "alert" : t.kind === "success" ? "check" : "info"} className="h-4 w-4" /></span>
              {t.text}
            </div>
          ))}
        </div>
      </SessionCtx.Provider>
    </ToastCtx.Provider>
  );
}
