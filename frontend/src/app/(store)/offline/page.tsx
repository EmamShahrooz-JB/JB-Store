"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusScreen } from "@/components/StatusScreen";

export default function OfflinePage() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const up = () => setOnline(navigator.onLine);
    up();
    window.addEventListener("online", up);
    window.addEventListener("offline", up);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", up); };
  }, []);
  return online ? (
    <StatusScreen icon="check" tone="mint" title="اتصال برقرار است" text="ارتباط شما با اینترنت و فروشگاه برقرار است.">
      <Link href="/" className="btn-primary">بازگشت به فروشگاه</Link>
    </StatusScreen>
  ) : (
    <StatusScreen icon="alert" tone="sun" title="اتصال اینترنت قطع است"
      text="به نظر می‌رسد دستگاه شما آفلاین است. اتصال وای‌فای یا دادهٔ همراه را بررسی کنید؛ به محض برقراری، صفحه دوباره قابل استفاده است.">
      <button onClick={() => window.location.reload()} className="btn-primary">تلاش دوباره</button>
    </StatusScreen>
  );
}
