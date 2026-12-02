import Link from "next/link";
import { StatusScreen } from "@/components/StatusScreen";
import { serverGet } from "@/lib/server";

export const metadata = { title: "وضعیت فروشگاه", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function MaintenancePage() {
  const st = (await serverGet<{ mode: string; message: string | null; until: string | null }>("/site/status", 0))?.data;
  if (!st) {
    return (
      <StatusScreen icon="server" tone="sun" title="ارتباط با فروشگاه برقرار نشد" text="سرویس موقتاً در دسترس نیست؛ چند دقیقهٔ دیگر دوباره سر بزنید.">
        <Link href="/" className="btn-primary">تلاش دوباره</Link>
      </StatusScreen>
    );
  }
  if (st.mode === "open") {
    return (
      <StatusScreen icon="check" tone="mint" title="فروشگاه باز است" text="همهٔ بخش‌های فروشگاه در دسترس است.">
        <Link href="/" className="btn-primary">رفتن به فروشگاه</Link>
      </StatusScreen>
    );
  }
  // Non-staff visitors already see the maintenance screen from the store layout; staff land here informed.
  return (
    <StatusScreen icon="cog" tone="sun" title={st.mode === "maintenance" ? "فروشگاه در حال به‌روزرسانی است" : "فروشگاه موقتاً غیرفعال است"} text={st.message || undefined}>
      <Link href="/" className="btn-primary">صفحه اصلی</Link>
    </StatusScreen>
  );
}
