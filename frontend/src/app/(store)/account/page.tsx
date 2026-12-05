"use client";
import Link from "next/link";
import { ForYou } from "@/components/ForYou";
import { Icon } from "@/components/Icon";
import { OrderRow } from "@/components/OrderRow";
import { useSession } from "@/components/providers";
import { ErrorBox } from "@/components/ui";
import { toman, faDigits } from "@/lib/format";
import type { Order } from "@/lib/types";
import { useApi } from "@/lib/useApi";

type Loyalty = { points: number; tier: { code: string; name: string } | null; next_tier: { name: string; min_points: number } | null; lifetime_points: number };

export default function Dashboard() {
  const { user } = useSession();
  const wallet = useApi<{ balance: string }>("/wallet");
  const orders = useApi<Order[]>("/orders?page_size=5");
  const loyalty = useApi<Loyalty>("/loyalty");
  const tickets = useApi<unknown[]>("/tickets?page_size=1");
  const needsName = user && !user.full_name;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black">سلام{user?.full_name ? `، ${user.full_name}` : ""}</h1>
        <p className="mt-1 text-sm text-ink-500">خلاصه حساب کاربری شما</p>
      </div>
      {user && !user.email_verified && <Link href="/account/verify-email" className="flex items-center gap-3 rounded-2xl bg-brand-50 p-4 text-sm text-brand-700"><Icon name="check" className="h-5 w-5" />آدرس ایمیل خود را برای دریافت امن اعلان‌ها ثبت و تأیید کنید.</Link>}
      {needsName && (
        <Link href="/account/security" className="flex items-center gap-3 rounded-2xl bg-sun-100 p-4 text-sm text-ink-800">
          <Icon name="info" className="h-5 w-5 text-sun-600" /> نام خود را در بخش «امنیت و اتصال‌ها» تکمیل کنید.
        </Link>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Link href="/account/wallet" className="on-dark relative overflow-hidden rounded-[var(--radius-card)] bg-night-900 p-5 text-white shadow-[var(--shadow-lift)]">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_10%_0%,#7c5cff99,transparent_65%)]" />
          <div className="relative">
            <div className="flex items-center gap-2 text-sm text-ink-300"><Icon name="wallet" className="h-4 w-4" /> موجودی کیف پول</div>
            <div className="mt-3 text-2xl font-black">{wallet.data ? toman(wallet.data.balance) : "…"}</div>
            <div className="mt-4 text-xs text-brand-100">شارژ و تراکنش‌ها ←</div>
          </div>
        </Link>
        <Link href="/account/club" className="card p-5 transition hover:shadow-[var(--shadow-lift)]">
          <div className="flex items-center gap-2 text-sm text-ink-500"><Icon name="star" className="h-4 w-4 text-sun-500" /> باشگاه مشتریان</div>
          <div className="mt-3 text-2xl font-black">{loyalty.data ? `${faDigits(loyalty.data.points)} امتیاز` : "…"}</div>
          <div className="mt-4 text-xs text-ink-500">سطح: <b className="text-ink-800">{loyalty.data?.tier?.name || "عادی"}</b></div>
        </Link>
        <Link href="/account/tickets" className="card p-5 transition hover:shadow-[var(--shadow-lift)]">
          <div className="flex items-center gap-2 text-sm text-ink-500"><Icon name="ticket" className="h-4 w-4 text-brand-600" /> تیکت‌ها</div>
          <div className="mt-3 text-2xl font-black">{tickets.meta ? faDigits(tickets.meta.total) : "…"}</div>
          <div className="mt-4 text-xs text-ink-500">ارسال تیکت جدید ←</div>
        </Link>
      </div>
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h2 className="font-bold">آخرین سفارش‌ها</h2>
          <Link href="/account/orders" className="text-sm font-semibold text-brand-600">همه سفارش‌ها</Link>
        </div>
        {orders.error ? <div className="p-5"><ErrorBox text={orders.error} onRetry={orders.reload} /></div>
          : !orders.data ? <div className="h-40 animate-pulse bg-ink-50" />
          : orders.data.length === 0 ? <p className="p-8 text-center text-sm text-ink-500">هنوز سفارشی ثبت نکرده‌اید. <Link href="/products" className="font-semibold text-brand-600">شروع خرید</Link></p>
          : <div className="divide-y divide-ink-100">{orders.data.map((o) => <OrderRow key={o.number} o={o} />)}</div>}
      </div>
      <ForYou className="" limit={4} hideWhenPopular={false} />
    </div>
  );
}
