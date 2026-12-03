"use client";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "./Icon";
import { THEME_KEY, type ThemePref } from "@/lib/theme";

const META_LIGHT = "#6542f5";
const META_DARK = "#0d0a1f";

function systemDark() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}
function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch { return "system"; }
}
function apply(pref: ThemePref, animate: boolean) {
  const root = document.documentElement;
  const dark = pref === "dark" || (pref === "system" && systemDark());
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (animate && !reduce) {
    root.classList.add("theme-anim");
    window.setTimeout(() => root.classList.remove("theme-anim"), 420);
  }
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? META_DARK : META_LIGHT));
  return dark;
}

/** Shared state hook: current preference, resolved theme and a setter that persists + broadcasts. */
export function useTheme() {
  const [pref, setPrefState] = useState<ThemePref>("system");
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const p = readPref();
    setPrefState(p);
    setDark(apply(p, false));
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystem = () => { if (readPref() === "system") setDark(apply("system", true)); };
    const onSync = () => { const q = readPref(); setPrefState(q); setDark(apply(q, true)); };
    const onStorage = (e: StorageEvent) => { if (e.key === THEME_KEY) onSync(); };
    mq.addEventListener("change", onSystem);
    window.addEventListener("jb:theme", onSync);
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", onSystem);
      window.removeEventListener("jb:theme", onSync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setPref = useCallback((p: ThemePref) => {
    try { if (p === "system") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, p); } catch { /* private mode */ }
    setPrefState(p);
    setDark(apply(p, true));
    window.dispatchEvent(new Event("jb:theme"));
  }, []);

  return { pref, dark, setPref };
}

/** Compact icon button: flips between light and dark (an explicit choice overrides the OS setting). */
export function ThemeToggle({ className = "btn-ghost h-11 w-11 px-0" }: { className?: string }) {
  const { dark, setPref } = useTheme();
  const label = dark ? "تغییر به حالت روشن" : "تغییر به حالت تاریک";
  return (
    <button type="button" onClick={() => setPref(dark ? "light" : "dark")} className={`group ${className}`} aria-label={label} title={label} aria-pressed={dark}>
      <span className="relative grid h-5 w-5 place-items-center" aria-hidden="true">
        <Icon name="sun" className={`absolute h-5 w-5 transition duration-300 ${dark ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100"}`} />
        <Icon name="moon" className={`absolute h-5 w-5 transition duration-300 ${dark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0"}`} />
      </span>
    </button>
  );
}

/** Three-way segmented control (light / system / dark) for settings screens. */
export function ThemeSegmented() {
  const { pref, setPref } = useTheme();
  const opts: [ThemePref, string, string][] = [["light", "روشن", "sun"], ["system", "مطابق دستگاه", "monitor"], ["dark", "تاریک", "moon"]];
  return (
    <div role="radiogroup" aria-label="حالت نمایش" className="inline-flex flex-wrap gap-1 rounded-2xl bg-ink-50 p-1 ring-1 ring-ink-100">
      {opts.map(([k, l, ic]) => (
        <button key={k} type="button" role="radio" aria-checked={pref === k} onClick={() => setPref(k)}
          className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm transition ${pref === k ? "bg-surface font-bold text-brand-700 shadow-[var(--shadow-soft)]" : "text-ink-500 hover:text-ink-800"}`}>
          <Icon name={ic} className="h-4 w-4" />{l}
        </button>
      ))}
    </div>
  );
}
