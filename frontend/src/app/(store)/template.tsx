// Re-mounted on every storefront navigation → soft page-enter animation (respects prefers-reduced-motion via CSS).
export default function StoreTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-page">{children}</div>;
}
