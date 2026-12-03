"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [offline, setOffline] = useState(false);
  useEffect(() => { setOffline(typeof navigator !== "undefined" && !navigator.onLine); }, [error]);
  return (
    <div className="mx-auto max-w-lg px-4 py-24 text-center">
      <span className={`clay-icon mx-auto mb-5 h-20 w-20 bg-gradient-to-br ${offline ? "from-sun-100 to-surface text-sun-700" : "from-danger-50 to-surface text-danger-600"}`}><Icon name="alert" className="h-9 w-9" /></span>
      <h1 className="text-2xl font-black">{offline ? "اتصال اینترنت قطع است" : "خطایی رخ داد"}</h1>
      <p className="mt-3 leading-8 text-ink-500">{offline ? "اتصال خود را بررسی کنید و دوباره تلاش کنید." : "مشکلی در نمایش این صفحه پیش آمد. لطفاً دوباره تلاش کنید؛ اگر ادامه داشت، آن را گزارش دهید."}</p>
      {error.digest && <p className="mt-2 text-xs text-ink-400">کد پیگیری خطا: <span className="ltr inline-block">{error.digest}</span></p>}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button onClick={reset} className="btn-primary">تلاش مجدد</button>
        <Link href="/" className="btn-outline">صفحه اصلی</Link>
        {!offline && <Link href={`/feedback?type=bug${error.digest ? `&page=${encodeURIComponent("digest:" + error.digest)}` : ""}`} className="btn-ghost">گزارش مشکل</Link>}
      </div>
    </div>
  );
}
