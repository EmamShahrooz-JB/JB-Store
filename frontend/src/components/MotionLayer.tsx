"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Site-wide motion runtime (one instance, mounted from the store layout).
 *
 *  1. adds `js-motion` to <html> so `[data-reveal]` blocks start hidden only when JS can reveal them;
 *  2. observes every `[data-reveal]` and reveals it on entry — including nodes added later by client
 *     navigation, sorted filtering or infinite lists (MutationObserver);
 *  3. renders the top scroll-progress bar and the back-to-top bubble with a progress ring.
 *
 * Everything is a no-op for `prefers-reduced-motion: reduce`.
 */
export function MotionLayer() {
  const [showTop, setShowTop] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (reduced() || typeof IntersectionObserver === "undefined") return;
    root.classList.add("js-motion");

    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        el.classList.add("is-in");
        io.unobserve(el);
      }
    }, { threshold: 0.1, rootMargin: "0px 0px -4% 0px" });

    const scan = () => {
      document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-in)").forEach((el) => {
        if (el.dataset.observed) return;
        el.dataset.observed = "1";
        const d = Number(el.dataset.reveal);
        if (Number.isFinite(d) && d > 0) el.style.setProperty("--d", `${Math.min(d, 600)}ms`);
        io.observe(el);
      });
    };
    scan();
    // client-side navigation and filter re-renders swap the tree without a reload → pick up the new
    // blocks, but coalesce the DOM chatter (live search, cart updates) into one scan per frame.
    let queued = 0;
    const mo = new MutationObserver(() => {
      if (queued) return;
      queued = requestAnimationFrame(() => { queued = 0; scan(); });
    });
    mo.observe(document.body, { childList: true, subtree: true });

    return () => { io.disconnect(); mo.disconnect(); cancelAnimationFrame(queued); root.classList.remove("js-motion"); };
  }, []);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      if (bar.current) bar.current.style.transform = `scaleX(${p.toFixed(4)})`;
      if (top.current) top.current.style.setProperty("--p", p.toFixed(3));
      setShowTop(y > 700);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(tick); };
    tick();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);

  return (
    <>
      <div ref={bar} className="scroll-progress" aria-hidden="true" />
      <button ref={top} type="button" aria-label="بازگشت به بالای صفحه" title="بازگشت به بالا"
        onClick={() => window.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" })}
        className={`back-top ${showTop ? "on" : ""}`}>
        <Icon name="chevron" className="h-4 w-4 -rotate-90" />
      </button>
    </>
  );
}

/** Pointer-following glow for a hero surface. Drop it inside the element that should glow. */
export function Spotlight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reduced()) return;
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    host.classList.add("spotlight-host");
    const move = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      el.style.setProperty("--x", `${((e.clientX - r.left) / r.width) * 100}%`);
      el.style.setProperty("--y", `${((e.clientY - r.top) / r.height) * 100}%`);
    };
    host.addEventListener("pointermove", move, { passive: true });
    return () => { host.removeEventListener("pointermove", move); host.classList.remove("spotlight-host"); };
  }, []);
  return <div ref={ref} className="spotlight" aria-hidden="true" />;
}
