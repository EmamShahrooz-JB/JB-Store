import { ICON_ALIASES, MATERIAL_FILLED, MATERIAL_SYMBOLS } from "@/lib/material-symbols.generated";

type Shape = { readonly viewBox: string; readonly paths: readonly string[] };
const symbols: Readonly<Record<string, Shape>> = MATERIAL_SYMBOLS;
const aliases: Readonly<Record<string, string>> = ICON_ALIASES;
const filledSymbols: Readonly<Record<string, Shape>> = MATERIAL_FILLED;

export const hasIcon = (name?: string | null): boolean => !!name &&
  (Object.prototype.hasOwnProperty.call(aliases, name) || Object.prototype.hasOwnProperty.call(symbols, name));

/** Official Google Material Symbols Rounded. Local SVG paths; no icon fonts or CDN. */
export function Icon({ name, className = "h-5 w-5", filled = false }: {
  name: string;
  className?: string;
  filled?: boolean;
}) {
  const materialName = Object.prototype.hasOwnProperty.call(aliases, name) ? aliases[name] :
    Object.prototype.hasOwnProperty.call(symbols, name) ? name : "help";
  const shape = (filled && filledSymbols[materialName]) || symbols[materialName];
  return (
    <svg viewBox={shape.viewBox} fill="currentColor" className={className} aria-hidden="true" focusable="false" data-material-icon={materialName}>
      {shape.paths.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}
