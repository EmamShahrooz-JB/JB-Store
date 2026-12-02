"use client";
import Link from "next/link";
import { Icon } from "./Icon";
import { useSession } from "./providers";

/** Home-page call to action: invites guests to sign in; signed-in customers go straight to the catalogue. */
export function HomeCta() {
  const { user, loading } = useSession();
  const member = !loading && !!user;
  return (
    <>
      <h2 className="text-2xl font-black leading-[1.6] md:text-3xl">
        {member ? <>خرید بعدی‌ات را <span className="text-gradient bg-gradient-to-l from-sun-400 to-bubble-500">در چند دقیقه</span> انجام بده.</>
          : <>آماده‌ای اولین خریدت را <span className="text-gradient bg-gradient-to-l from-sun-400 to-bubble-500">در چند دقیقه</span> انجام بدهی؟</>}
      </h2>
      <p className="mt-3 text-sm leading-8 text-ink-200">
        {member ? "سفارش‌ها، کیف پول و تیکت‌هایت در وب، تلگرام و بله یکسان است." : "با شماره موبایل وارد شو؛ بدون رمز عبور و بدون پیچیدگی."}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        {member ? (
          <>
            <Link href="/products" className="btn-primary h-12 px-7 text-base">مشاهده محصولات <Icon name="chevron" className="h-4 w-4" /></Link>
            <Link href="/account/orders" className="btn h-12 bg-white/10 px-6 text-white ring-1 ring-white/25 hover:bg-white/20">سفارش‌های من</Link>
          </>
        ) : (
          <Link href="/login" className="btn-primary h-12 px-7 text-base">ورود / ثبت‌نام <Icon name="chevron" className="h-4 w-4" /></Link>
        )}
      </div>
    </>
  );
}
