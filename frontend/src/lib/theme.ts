// Theme preference helpers (plain module — safe for server and client components).
export type ThemePref = "light" | "dark" | "system";
export const THEME_KEY = "jb_theme";

/**
 * Runs inline in <head> before first paint, so the page never flashes the wrong theme.
 * Kept tiny and dependency-free; any storage error falls back to the OS preference.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}");var d=p==="dark"||((p!=="light")&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";}catch(e){}})();`;
