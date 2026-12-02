"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { RequireAuth } from "@/components/RequireAuth";
import { PageLoader } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, toman } from "@/lib/format";

type Payment = { id: string; purpose: "order" | "topup"; gateway: string; amount: string; status: string; ref_id: string | null; card_pan: string | null; verified_at: string | null; failure_reason: string | null; order_number: string | null };

function Result() {
  const sp = useSearchParams();
  const id = sp.get("id");
  const status = sp.get("status");
  const [p, setP] = useState<Payment | null>(null);
  const [error, setError] = useState<string | null>(id ? null : status === "not_found" ? "تراکنش یافت نشد." : "در پردازش پرداخت خطایی رخ داد.");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!id) return;
    let stop = false;
    api<Payment>(`/payments/${id}`).then((r) => {
      if (stop) return;
      setP(r);
      // pending: gateway verification will be retried server-side; poll a few times
      if (r.status === "pending" && tries < 6) setTimeout(() => setTries((t) => t + 1), 4000);
    }).catch((e) => setError(e.message));
    return () => { stop = true; };
  }, [id, tries]);

  // Opened directly (no gateway callback parameters): nothing to report.
  if (!id && !status) {
    return (
      <Shell tone="wait" icon="info" title="تراکنشی برای نمایش وجود ندارد">
        <p className="text-ink-500">این صفحه پس از بازگشت از درگاه بانکی، نتیجه پرداخت را نشان می‌دهد.</p>
        <p className="mt-2 text-sm text-ink-400">وضعیت سفارش‌ها و تراکنش‌های خود را از حساب کاربری پیگیری کنید.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link href="/account/orders" className="btn-dark">سفارش‌های من</Link>
          <Link href="/account/wallet" className="btn-outline">کیف پول</Link>
        </div>
      </Shell>
    );
  }
  if (error) {
    return (
      <Shell tone="danger" icon="alert" title="پرداخت ناموفق">
        <p className="text-ink-500">{error}</p>
        <p className="mt-2 text-sm text-ink-400">اگر مبلغی از حساب شما کسر شده، طی ۷۲ ساعت توسط بانک بازگردانده می‌شود یا پس از تأیید به کیف پول شما واریز خواهد شد.</p>
        <Link href="/account/orders" className="btn-dark mt-6">سفارش‌های من</Link>
      </Shell>
    );
  }
  if (!p) return <PageLoader />;
  const ok = p.status === "succeeded";
  const pending = p.status === "pending";
  return (
    <Shell tone={ok ? "ok" : pending ? "wait" : "danger"} icon={ok ? "check" : pending ? "clock" : "x"}
      title={ok ? "پرداخت موفق" : pending ? "در انتظار تأیید بانک" : "پرداخت ناموفق"}>
      <dl className="mx-auto mt-2 w-full max-w-sm space-y-2.5 text-sm">
        <Row k="مبلغ" v={toman(p.amount)} />
        {p.ref_id && <Row k="کد پیگیری بانک" v={<span className="ltr font-bold">{faDigits(p.ref_id)}</span>} />}
        {p.card_pan && <Row k="کارت" v={<span className="ltr">{faDigits(p.card_pan)}</span>} />}
        {p.verified_at && <Row k="زمان" v={faDateTime(p.verified_at)} />}
        {p.order_number && <Row k="سفارش" v={<span className="ltr">{p.order_number}</span>} />}
      </dl>
      {!ok && !pending && <p className="mt-4 text-sm text-ink-500">{p.failure_reason || "پرداخت توسط بانک تأیید نشد."} در صورت کسر وجه، مبلغ بازگردانده می‌شود.</p>}
      {pending && <p className="mt-4 text-sm text-ink-500">نتیجه به‌صورت خودکار بررسی می‌شود؛ نیازی به پرداخت مجدد نیست.</p>}
      <div className="mt-7 flex flex-wrap justify-center gap-2">
        {p.purpose === "order" && p.order_number ? (
          <>
            <Link href={`/account/orders/${p.order_number}`} className="btn-primary">مشاهده سفارش</Link>
            {!ok && !pending && <Link href={`/checkout/${p.order_number}`} className="btn-outline">تلاش مجدد</Link>}
          </>
        ) : (
          <Link href="/account/wallet" className="btn-primary">کیف پول</Link>
        )}
      </div>
    </Shell>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-4 border-b border-dashed border-ink-100 pb-2.5"><dt className="text-ink-500">{k}</dt><dd>{v}</dd></div>;
}

function Shell({ tone, icon, title, children }: { tone: "ok" | "wait" | "danger"; icon: string; title: string; children: React.ReactNode }) {
  const c = tone === "ok" ? "bg-brand-600" : tone === "wait" ? "bg-sun-500" : "bg-danger-600";
  return (
    <div className="mx-auto max-w-lg px-4 py-14">
      <div className="card flex flex-col items-center p-8 text-center">
        <span className={`grid h-16 w-16 place-items-center rounded-full text-white ${c}`}><Icon name={icon} className="h-8 w-8" strokeWidth={2.4} /></span>
        <h1 className="mb-4 mt-4 text-2xl font-black">{title}</h1>
        {children}
      </div>
    </div>
  );
}

export default function PaymentResultPage() {
  return <Suspense fallback={<PageLoader />}><RequireAuth><Result /></RequireAuth></Suspense>;
}
