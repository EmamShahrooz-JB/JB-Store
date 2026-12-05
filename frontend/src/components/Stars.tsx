import { Icon } from "./Icon";
import { faDigits } from "@/lib/format";


/** Read-only star rating with fractional fill (RTL-aware: fills from the right). */
export function Stars({ value, size = "h-4 w-4", className = "" }: { value: number; size?: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`} role="img" aria-label={`امتیاز ${faDigits(value.toFixed(1))} از ۵`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = Math.max(0, Math.min(1, value - (i - 1)));
        return (
          <span key={i} className={`relative inline-block ${size}`} aria-hidden="true">
            <Icon name="star" filled className={`absolute inset-0 ${size} text-ink-200`} />
            <span className="absolute inset-y-0 right-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
              <Icon name="star" filled className={`${size} text-sun-500 drop-shadow-[0_1px_1px_rgb(180_120_0/0.35)]`} />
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
      <Icon name="star" filled className="h-3.5 w-3.5 text-sun-500" />
      {faDigits(rating)} <span className="font-medium text-ink-400">({faDigits(count)})</span>
    </span>
  );
}
