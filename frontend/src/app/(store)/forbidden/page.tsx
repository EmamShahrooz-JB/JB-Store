import Link from "next/link";
import { StatusScreen } from "@/components/StatusScreen";

export const metadata = { title: "دسترسی محدود", robots: { index: false } };

export default function ForbiddenPage() {
  return (
    <StatusScreen code="۴۰۳" icon="lock" tone="danger" title="به این صفحه دسترسی ندارید"
      text="این بخش فقط برای کاربران مجاز در دسترس است. اگر فکر می‌کنید اشتباهی رخ داده، با حساب درست وارد شوید یا با پشتیبانی تماس بگیرید.">
      <Link href="/" className="btn-primary">صفحه اصلی</Link>
      <Link href="/login" className="btn-outline">ورود با حساب دیگر</Link>
    </StatusScreen>
  );
}
