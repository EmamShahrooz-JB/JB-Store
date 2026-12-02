// Product art: real image when available, otherwise a deterministic generative clay "card" based on the title.
const PALETTES = [
  ["#6542f5", "#b39dff"], ["#ff6fb1", "#ffb3d6"], ["#ff9a3d", "#ffd36b"], ["#17b8a6", "#7ef0d4"],
  ["#2f7bff", "#7ed3ff"], ["#a43cff", "#e08bff"], ["#ff5a7e", "#ffb1a3"], ["#3a2f8f", "#8478f0"],
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function ProductImage({ src, title, className = "" }: { src: string | null; title: string; className?: string }) {
  if (src) {
    return <img src={src} alt={title} loading="lazy" decoding="async" className={`h-full w-full object-cover ${className}`} />;
  }
  const h = hash(title);
  const [a, b] = PALETTES[h % PALETTES.length];
  // Use the most distinctive word of the title (skip generic leading words) as the card's label.
  const GENERIC = new Set(["اشتراک", "گیفت", "کارت", "خرید", "پرداخت", "هزینه", "یک", "ماهانه", "یک‌ماهه"]);
  const words = title.replace(/[()]/g, "").split(/\s+/).filter(Boolean);
  const label = words.find((w) => !GENERIC.has(w) && !/^[\d۰-۹]+$/.test(w)) || words[0] || "JB";
  return (
    <div className={`@container relative h-full w-full overflow-hidden ${className}`} style={{ background: `linear-gradient(145deg, ${b}, ${a})` }} role="img" aria-label={title}>
      <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <radialGradient id={`g${h}`} cx="30%" cy="25%" r="70%"><stop offset="0" stopColor="#fff" stopOpacity=".75" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        </defs>
        <circle cx={150 - (h % 40)} cy={50 + (h % 30)} r="62" fill={`url(#g${h})`} />
        <circle cx={30 + (h % 50)} cy="170" r="46" fill="#fff" opacity=".16" />
        <rect x={110 + (h % 30)} y="108" width="64" height="64" rx="22" fill="#fff" opacity=".2" transform={`rotate(${(h % 40) - 20} 140 140)`} />
        <circle cx="168" cy="26" r="8" fill="#fff" opacity=".55" />
      </svg>
      <span className="absolute inset-x-2 bottom-2 flex items-end justify-between gap-2 text-white @[10rem]:inset-x-4 @[10rem]:bottom-4">
        <span className="truncate text-sm font-black drop-shadow-[0_3px_6px_rgb(0_0_0/0.25)] @[8rem]:text-xl @[12rem]:text-2xl @[16rem]:text-3xl">{label}</span>
        <span className="ltr hidden shrink-0 rounded-lg bg-white/25 @[8rem]:inline px-2 py-0.5 text-[10px] font-black tracking-widest shadow-[inset_0_1px_2px_rgb(255_255_255/0.6)]">JB</span>
      </span>
    </div>
  );
}
