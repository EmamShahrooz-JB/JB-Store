"use client";
import { Icon } from "@/components/Icon";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-lg px-4 py-24 text-center">
      <span className="clay-icon mx-auto mb-5 h-20 w-20 bg-gradient-to-br from-danger-50 to-white text-danger-600"><Icon name="alert" className="h-9 w-9" /></span>
      <h1 className="text-2xl font-black">خطایی رخ داد</h1>
      <p className="mt-3 leading-8 text-ink-500">لطفاً دوباره تلاش کنید. اگر مشکل ادامه داشت با پشتیبانی تماس بگیرید.</p>
      <button onClick={reset} className="btn-primary mt-8">تلاش مجدد</button>
    </div>
  );
}
