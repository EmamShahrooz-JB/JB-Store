import { faDigits } from "@/lib/format";

const STAR = "m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z";

/** Read-only star rating with fractional fill (RTL-aware: fills from the right). */
export function Stars({ value, size = "h-4 w-4", className = "" }: { value: number; size?: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`} role="img" aria-label={`امتیاز ${faDigits(value.toFixed(1))} از ۵`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = Math.max(0, Math.min(1, value - (i - 1)));
        return (
          <span key={i} className={`relative inline-block ${size}`} aria-hidden="true">
            <svg viewBox="0 0 24 24" className={`absolute inset-0 ${size} text-ink-200`} fill="currentColor"><path d={STAR} /></svg>
            <span className="absolute inset-y-0 right-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
              <svg viewBox="0 0 24 24" className={`${size} text-sun-500 drop-shadow-[0_1px_1px_rgb(180_120_0/0.35)]`} fill="currentColor"><path d={STAR} /></svg>
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function RatingBadge({ rating, count }: { rating?: string | null; count?: number }) {
  if (!rating || !count) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-bold text-ink-600">
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-sun-500" fill="currentColor" aria-hidden="true"><path d={STAR} /></svg>
      {faDigits(rating)} <span className="font-medium text-ink-400">({faDigits(count)})</span>
    </span>
  );
}
