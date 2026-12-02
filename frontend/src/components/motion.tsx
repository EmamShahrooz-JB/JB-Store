"use client";
import { faDigits } from "@/lib/format";
import { useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode } from "react";

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = () => typeof window !== "undefined" && window.matchMedia("(hover: none)").matches;

/** Scroll-reveal wrapper: fades/slides children in once when they enter the viewport. */
export function Reveal({
  children, delay = 0, from = "up", className = "", as: Tag = "div",
}: { children: ReactNode; delay?: number; from?: "up" | "left" | "right" | "zoom"; className?: string; as?: ElementType }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced() || typeof IntersectionObserver === "undefined") { el.classList.add("is-in"); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const dir = from === "left" ? "reveal-left" : from === "right" ? "reveal-right" : from === "zoom" ? "reveal-zoom" : "";
  return <Tag ref={ref} className={`reveal ${dir} ${className}`} style={{ "--d": `${delay}ms` } as CSSProperties}>{children}</Tag>;
}

/** Subtle interactive 3D tilt following the pointer (desktop only). */
export function Tilt({ children, max = 8, className = "", style }: { children: ReactNode; max?: number; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const onMove = (e: React.PointerEvent) => {
    if (reduced() || coarse()) return;
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      el.style.transform = `perspective(900px) rotateX(${(-py * max).toFixed(2)}deg) rotateY(${(px * max).toFixed(2)}deg) translateZ(0)`;
    });
  };
  const reset = () => {
    cancelAnimationFrame(raf.current);
    if (ref.current) ref.current.style.transform = "";
  };
  return (
    <div ref={ref} onPointerMove={onMove} onPointerLeave={reset} className={`tilt ${className}`} style={style}>
      {children}
    </div>
  );
}

/** Parallax: translates children by scroll position * speed (rAF-throttled, disabled for reduced motion). */
export function Parallax({ children, speed = 0.15, className = "", style }: { children: ReactNode; speed?: number; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reduced()) return;
    let raf = 0;
    const tick = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.parentElement?.getBoundingClientRect() ?? el.getBoundingClientRect();
      const off = (r.top + r.height / 2 - window.innerHeight / 2) * speed;
      el.style.transform = `translate3d(0, ${off.toFixed(1)}px, 0)`;
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(tick); };
    tick();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, [speed]);
  return <div ref={ref} className={className} style={style}>{children}</div>;
}

/** Counts up to a number once visible. */
export function CountUp({ to, format = faDigits }: { to: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(reduced() ? to : 0);
  useEffect(() => {
    if (reduced()) return;
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / 1400);
        setV(Math.round(to * (1 - Math.pow(1 - p, 3))));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [to]);
  return <span ref={ref}>{format(v)}</span>;
}

/** Fixed, GPU-friendly aurora background (transform-only animation, no blur filters). */
export function Aurora() {
  return (
    <div className="aurora" aria-hidden="true">
      <i style={{ width: "42vw", height: "42vw", top: "-14vw", right: "-10vw", background: "radial-gradient(circle at 30% 30%, #b9a6ff, transparent 70%)" }} />
      <i style={{ width: "36vw", height: "36vw", top: "35vh", left: "-14vw", animationDelay: "-7s", background: "radial-gradient(circle at 60% 40%, #ffb8d9, transparent 70%)" }} />
      <i style={{ width: "38vw", height: "38vw", bottom: "-16vw", right: "10vw", animationDelay: "-13s", background: "radial-gradient(circle at 50% 50%, #9be8ff, transparent 70%)" }} />
    </div>
  );
}

/** Global click ripple for clay buttons (event delegation → zero per-button cost). */
export function useGlobalRipple() {
  useEffect(() => {
    const SEL = ".btn-primary, .btn-dark, .btn-outline, .btn-danger";
    const h = (e: PointerEvent) => {
      if (reduced()) return;
      const btn = (e.target as HTMLElement).closest?.(SEL) as HTMLElement | null;
      if (!btn || (btn as HTMLButtonElement).disabled) return;
      const r = btn.getBoundingClientRect();
      const d = Math.max(r.width, r.height);
      const s = document.createElement("span");
      s.className = "ripple";
      s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
      btn.classList.add("ripple-host");
      btn.appendChild(s);
      setTimeout(() => s.remove(), 650);
    };
    document.addEventListener("pointerdown", h, { passive: true });
    return () => document.removeEventListener("pointerdown", h);
  }, []);
}
