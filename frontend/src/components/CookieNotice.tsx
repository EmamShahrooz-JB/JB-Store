"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

const KEY = "jb_cookie_ok";

/** Informational notice: only essential cookies are used (see /cookies), so this is a one-time acknowledgement. */
export function CookieNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => { try { setShow(!localStorage.getItem(KEY)); } catch { /* private mode */ } }, []);
  if (!show) return null;
  return (
    <div className="animate-rise fixed inset-x-3 bottom-20 z-[90] mx-auto flex max-w-xl flex-wrap items-center gap-3 rounded-3xl bg-surface/90 p-4 text-sm shadow-[0_24px_48px_-20px_rgb(28_22_66/0.5)] ring-1 ring-ink-100 backdrop-blur-xl md:bottom-6" role="dialog" aria-label="اطلاع‌رسانی کوکی">
      <p className="min-w-0 flex-1 leading-7 text-ink-600">JB Store فقط از کوکی‌های ضروری برای ورود و امنیت استفاده می‌کند. <Link href="/cookies" className="font-bold text-brand-700">بیشتر بدانید</Link></p>
      <button className="btn-dark h-10 px-5 text-sm" onClick={() => { try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ } setShow(false); }}>متوجه شدم</button>
    </div>
  );
}
