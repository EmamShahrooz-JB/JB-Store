import Link from "next/link";

/**
 * Official JB Store emblem (public/brand/*). Square artwork with a transparent neon glow, rendered at a
 * fixed 1:1 box so the aspect ratio is always preserved. srcSet picks a sharp asset for HiDPI screens.
 */
export function BrandMark({ size = 48, className = "", priority = false }: { size?: number; className?: string; priority?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/jb-store-logo-192.webp"
      srcSet="/brand/jb-store-logo-96.webp 96w, /brand/jb-store-logo-192.webp 192w, /brand/jb-store-logo-384.webp 384w, /brand/jb-store-logo-512.webp 512w"
      sizes={`${size}px`}
      width={size}
      height={size}
      alt="JB Store"
      decoding="async"
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      draggable={false}
      className={`aspect-square shrink-0 select-none object-contain ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

export function Logo({ compact = false, tone = "dark", size = 52, href = "/" }: { compact?: boolean; tone?: "dark" | "light"; size?: number; href?: string }) {
  return (
    <Link href={href} className="group inline-flex shrink-0 items-center gap-2.5" aria-label="JB Store - صفحه اصلی">
      <BrandMark size={size} priority className="drop-shadow-[0_8px_14px_rgb(101_66_245/0.35)] transition duration-500 group-hover:-rotate-3 group-hover:scale-105" />
      {!compact && (
        <span className="whitespace-nowrap leading-tight">
          <span className={`block text-[16px] font-black sm:text-[17px] ${tone === "light" ? "text-white" : "text-ink-900"}`}>جی‌بی استور</span>
          <span className={`hidden text-[11px] font-semibold transition sm:block ${tone === "light" ? "text-ink-300 group-hover:text-brand-300" : "text-ink-400 group-hover:text-brand-600"}`}>بازار محصولات دیجیتال</span>
        </span>
      )}
    </Link>
  );
}
