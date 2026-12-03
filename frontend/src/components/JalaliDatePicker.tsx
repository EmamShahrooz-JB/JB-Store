"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { faDigits } from "@/lib/format";
import { JALALI_MONTHS, isoDateToJalali, jalaliMonthLength, jalaliToIsoDate, tehranParts, toGregorian } from "@/lib/jalali";

const WEEK = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

/**
 * Solar Hijri (Jalali) date picker. `value`/`onChange` use Gregorian "YYYY-MM-DD" (Tehran calendar day),
 * so callers keep sending the same format to the API; only the UI is Jalali.
 */
export function JalaliDatePicker({ value, onChange, placeholder = "انتخاب تاریخ", className = "", clearable = true, min, ariaLabel }: {
  value: string; onChange: (v: string) => void; placeholder?: string; className?: string; clearable?: boolean; min?: string; ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const today = tehranParts().date;
  const sel = isoDateToJalali(value);
  const [view, setView] = useState<[number, number]>(() => {
    const j = sel ?? isoDateToJalali(today)!;
    return [j[0], j[1]];
  });
  const ref = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);

  useEffect(() => {
    if (!open) return;
    const j = isoDateToJalali(value) ?? isoDateToJalali(today)!;
    setView([j[0], j[1]]);
    // Open upwards when there is not enough room below (e.g. near the bottom of a modal), then make sure it is fully visible.
    const r = ref.current?.getBoundingClientRect();
    setUp(!!r && window.innerHeight - r.bottom < 380 && r.top > 380);
    requestAnimationFrame(() => pop.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const [vy, vm] = view;
  const cells = useMemo(() => {
    const [gy, gm, gd] = toGregorian(vy, vm, 1);
    const offset = (new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay() + 1) % 7; // Saturday = 0
    const len = jalaliMonthLength(vy, vm);
    return [...Array(offset).fill(null), ...Array.from({ length: len }, (_, i) => i + 1)] as (number | null)[];
  }, [vy, vm]);

  const shift = (d: number) => {
    let m = vm + d, y = vy;
    if (m < 1) { m = 12; y -= 1; } else if (m > 12) { m = 1; y += 1; }
    setView([y, m]);
  };
  const label = sel ? faDigits(`${sel[2]} ${JALALI_MONTHS[sel[1] - 1]} ${sel[0]}`) : "";

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button type="button" aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open}
        className="input flex h-full w-full items-center justify-between gap-2 text-right" onClick={() => setOpen((o) => !o)}>
        <span className={`truncate ${sel ? "" : "text-ink-400"}`}>{label || placeholder}</span>
        <Icon name="calendar" className="h-4 w-4 shrink-0 text-ink-400" />
      </button>
      {open && (
        <div ref={pop} role="dialog" aria-label="تقویم" className={`absolute left-0 z-50 w-64 ${up ? "bottom-full mb-1" : "top-full mt-1"} rounded-2xl border border-ink-100 bg-surface p-3 text-sm shadow-xl`}>
          <div className="mb-2 flex items-center justify-between">
            <button type="button" className="grid h-8 w-8 place-items-center rounded-lg hover:bg-ink-50" aria-label="ماه قبل" onClick={() => shift(-1)}>
              <Icon name="chevron" className="h-4 w-4 rotate-180" />
            </button>
            <div className="flex items-center gap-1 font-bold">
              <span>{JALALI_MONTHS[vm - 1]}</span>
              <select aria-label="سال" className="rounded-md bg-transparent px-1 text-sm font-bold hover:bg-ink-50" value={vy} onChange={(e) => setView([+e.target.value, vm])}>
                {Array.from({ length: 16 }, (_, i) => vy - 10 + i).map((y) => <option key={y} value={y}>{faDigits(y)}</option>)}
              </select>
            </div>
            <button type="button" className="grid h-8 w-8 place-items-center rounded-lg hover:bg-ink-50" aria-label="ماه بعد" onClick={() => shift(1)}>
              <Icon name="chevron" className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] text-ink-400">{WEEK.map((w) => <div key={w} className="py-1">{w}</div>)}</div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {cells.map((d, i) => {
              if (d === null) return <div key={`e${i}`} />;
              const iso = jalaliToIsoDate(vy, vm, d);
              const disabled = !!min && iso < min;
              const active = iso === value, isToday = iso === today;
              return (
                <button key={iso} type="button" disabled={disabled} onClick={() => { onChange(iso); setOpen(false); }}
                  className={`h-8 rounded-lg text-xs transition ${active ? "bg-brand-solid font-bold text-white" : isToday ? "bg-brand-50 font-bold text-brand-700" : "hover:bg-ink-50"} ${disabled ? "cursor-not-allowed opacity-30" : ""}`}>
                  {faDigits(d)}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-ink-100 pt-2 text-xs">
            <button type="button" className="font-bold text-brand-700 hover:underline" onClick={() => { onChange(today); setOpen(false); }}>امروز</button>
            {clearable && value && <button type="button" className="text-ink-500 hover:text-danger-600" onClick={() => { onChange(""); setOpen(false); }}>پاک کردن</button>}
          </div>
        </div>
      )}
    </div>
  );
}
