"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { claimVpnNotice, getVisitorCountry, VPN_NOTICE_TEXT } from "@/lib/geoip-notice";
import styles from "./VpnNotice.module.css";

const DISPLAY_MS = 8000;
const EXIT_MS = 260;

/** Mount once in the root layout, outside page transitions and independent of auth. */
export function VpnNotice() {
  const [phase, setPhase] = useState<"hidden" | "visible" | "leaving">("hidden");
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const remaining = useRef(DISPLAY_MS);
  const paused = hovered || focused || !pageVisible;
  const dismiss = useCallback(() => setPhase((current) => current === "visible" ? "leaving" : current), []);

  useEffect(() => {
    let mounted = true;
    let scheduled = false;
    let started = false;
    let foreign = false;
    let delay: ReturnType<typeof setTimeout> | undefined;
    let idle: number | undefined;
    const display = () => {
      if (mounted && foreign && document.visibilityState !== "hidden" && claimVpnNotice()) setPhase("visible");
    };
    const run = () => {
      scheduled = false;
      if (!mounted || started || document.visibilityState === "hidden") return;
      started = true;
      // The shared lookup intentionally survives StrictMode/page remounts; it owns its 3s timeout.
      void getVisitorCountry().then((status) => {
        if (!mounted) return;
        foreign = status === "foreign";
        display();
      }).catch(() => { /* Advisory must never break the page. */ });
    };
    const schedule = () => {
      if (!mounted || started || scheduled || document.readyState !== "complete" || document.visibilityState === "hidden") return;
      scheduled = true;
      delay = setTimeout(() => {
        if ("requestIdleCallback" in window) idle = window.requestIdleCallback(run, { timeout: 2000 });
        else run();
      }, 1400);
    };
    const onVisibility = () => {
      setPageVisible(document.visibilityState !== "hidden");
      display();
      schedule();
    };
    setPageVisible(document.visibilityState !== "hidden");
    window.addEventListener("load", schedule, { once: true });
    document.addEventListener("visibilitychange", onVisibility);
    schedule();
    return () => {
      mounted = false;
      clearTimeout(delay);
      if (idle !== undefined && "cancelIdleCallback" in window) window.cancelIdleCallback(idle);
      window.removeEventListener("load", schedule);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (phase !== "visible" || paused) return;
    const startedAt = performance.now();
    const timer = setTimeout(dismiss, Math.max(0, remaining.current));
    return () => { clearTimeout(timer); remaining.current = Math.max(0, remaining.current - (performance.now() - startedAt)); };
  }, [phase, paused, dismiss]);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = setTimeout(() => setPhase("hidden"), EXIT_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  // Keep a live region mounted before its text arrives, without stealing focus or blocking clicks.
  return (
    <div className={styles.region} role="status" aria-live="polite" aria-atomic="true">
      {phase !== "hidden" && (
        <div className={`${styles.notice} ${phase === "leaving" ? styles.leaving : ""}`}
          onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
          onFocusCapture={() => setFocused(true)}
          onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
          <span className={styles.icon} aria-hidden="true">
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.5" /><path d="M3.5 12h17M12 3.5c2.1 2.4 3.2 5.2 3.2 8.5s-1.1 6.1-3.2 8.5C9.9 18.1 8.8 15.3 8.8 12s1.1-6.1 3.2-8.5Z" stroke="currentColor" strokeWidth="1.4" /></svg>
          </span>
          <div className={styles.content}>
            <p className={styles.title}>پیشنهادی برای تجربهٔ بهتر</p>
            <p className={styles.message}>{VPN_NOTICE_TEXT}</p>
          </div>
          <button className={styles.close} type="button" onClick={dismiss} aria-label="بستن پیشنهاد خاموش‌کردن VPN">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
          <span className={styles.progress} aria-hidden="true" style={{ animationPlayState: paused || phase === "leaving" ? "paused" : "running" }} />
        </div>
      )}
    </div>
  );
}
