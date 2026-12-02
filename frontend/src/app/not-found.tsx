import Link from "next/link";
import { Icon } from "@/components/Icon";

// Rendered both inside the storefront (with header/footer) and for unmatched URLs (bare shell).
export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-4 py-20 text-center">
      <div className="relative">
        <div className="animate-float text-[9rem] font-black leading-none text-gradient drop-shadow-[0_18px_16px_rgb(101_66_245/0.35)]">۴۰۴</div>
        <span className="clay-icon absolute -right-6 top-2 h-12 w-12 animate-float-rev bg-gradient-to-br from-sun-400 to-[#ff8a3d] text-white"><Icon name="search" /></span>
      </div>
      <h1 className="mt-2 text-2xl font-black">صفحه پیدا نشد</h1>
      <p className="mt-3 leading-8 text-ink-500">ممکن است آدرس اشتباه باشد یا این صفحه حذف شده باشد.</p>
      <div className="mt-8 flex gap-3"><Link href="/" className="btn-primary">صفحه اصلی</Link><Link href="/products" className="btn-outline">محصولات</Link></div>
    </div>
  );
}
