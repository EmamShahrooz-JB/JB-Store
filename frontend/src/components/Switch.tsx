"use client";
/** The project's toggle switch (owner-supplied design, styles in globals.css `.jb-switch`). Shared by storefront and console. */
export function Switch({ checked, onChange, label, disabled, size, ariaLabel }: {
  checked: boolean; onChange: (v: boolean) => void; label: React.ReactNode; disabled?: boolean; size?: "sm" | "md" | "lg"; ariaLabel?: string;
}) {
  const s = size || (label ? "md" : "sm");
  return (
    <label className={`inline-flex select-none items-center gap-3 text-sm ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
      <span className={`jb-switch jb-switch-${s}`}>
        <input type="checkbox" role="switch" className="jb-switch-input" checked={checked} disabled={disabled}
          aria-label={label ? undefined : ariaLabel} onChange={(e) => onChange(e.target.checked)} />
        <span aria-hidden className="jb-switch-ind jb-switch-on" />
        <span aria-hidden className="jb-switch-ind jb-switch-off" />
        <span aria-hidden className="jb-switch-knob" />
      </span>
      {label}
    </label>
  );
}
