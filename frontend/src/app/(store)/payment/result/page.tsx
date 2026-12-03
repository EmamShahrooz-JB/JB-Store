"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useSession } from "@/components/providers";
import { RequireAuth } from "@/components/RequireAuth";
import { CopyButton, PageLoader } from "@/components/ui";
import { api } from "@/lib/api";
import { faDateTime, faDigits, toman } from "@/lib/format";

type Payment = { id: string; purpose: "order" | "topup"; gateway: string; amount: string; status: string; ref_id: string | null; card_pan: string | null; verified_at: string | null; failure_reason: string | null; order_number: string | null };
type Tone = "ok" | "wait" | "cancel" | "danger";

const POLLS = 8;

function Result() {
  const sp = useSearchParams();
  const id = sp.get("id");
  const status = sp.get("status");
  const userCancelled = sp.get("gw") === "cancelled";
  const { refreshCart } = useSession();
  const [p, setP] = useState<Payment | null>(null);
  const [error, setError] = useState<string | null>(id ? null : status === "not_found" ? "تراکنش یافت نشد." : status ? "در پردازش پرداخت خطایی رخ داد." : null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!id) return;
    let stop = false;
    api<Payment>(`/payments/${id}`).then((r) => {
      if (stop) return;
      setP(r);
      if (r.status === "succeeded") refreshCart();
      // pending: verification is retried server-side; poll a few times
      if ((r.status === "pending" || r.status === "initiated") && tries < POLLS) setTimeout(() => setTries((t) => t + 1), 4000);
    }).catch((e) => setError(e.message));
    return () => { stop = true; };
  }, [id, tries, refreshCart]);

  if (!id && !status) {
    return (
      <Shell tone="wait" icon="info" title="تراکنشی برای نمایش وجود ندارد" subtitle="این صفحه پس از بازگشت از درگاه بانکی، نتیجهٔ پرداخت را نشان می‌دهد.">
        <Actions><Link href="/account/orders" className="btn-dark">سفارش‌های من</Link><Link href="/account/wallet" className="btn-outline">کیف پول</Link></Actions>
      </Shell>
    );
  }
  if (error) {
    return (
      <Shell tone="danger" icon="alert" title="خطا در پردازش پرداخت" subtitle={error}>
        <Notes items={["اگر مبلغی از حساب شما کسر شده، پس از تأیید نهایی بانک به‌طور خودکار به سفارش یا کیف پول شما منظور می‌شود.", "در غیر این صورت بانک ظرف حداکثر ۷۲ ساعت مبلغ را بازمی‌گرداند."]} />
        <Actions><Link href="/account/orders" className="btn-dark">سفارش‌های من</Link><Link href="/account/tickets/new" className="btn-outline">تماس با پشتیبانی</Link></Actions>
      </Shell>
    );
  }
  if (!p) return <PageLoader />;

  const ok = p.status === "succeeded";
  const pending = p.status === "pending" || p.status === "initiated";
  const tone: Tone = ok ? "ok" : pending ? "wait" : userCancelled ? "cancel" : "danger";
  const isOrder = p.purpose === "order" && p.order_number;
  const title = { ok: "پرداخت با موفقیت انجام شد", wait: "در انتظار تأیید بانک", cancel: "پرداخت لغو شد", danger: "پرداخت ناموفق بود" }[tone];
  const subtitle = {
    ok: isOrder ? "سفارش شما ثبت شد و فرایند تحویل آغاز شده است." : "مبلغ به کیف پول شما اضافه شد.",
    wait: "نتیجه به‌صورت خودکار بررسی می‌شود؛ لطفاً دوباره پرداخت نکنید.",
    cancel: "پرداخت را در درگاه لغو کردید و مبلغی از حساب شما کسر نشده است.",
    danger: p.failure_reason || "پرداخت توسط بانک تأیید نشد.",
  }[tone];

  return (
    <Shell tone={tone} icon={{ ok: "check", wait: "clock", cancel: "x", danger: "alert" }[tone]} title={title} subtitle={subtitle}>
      {pending && (
        <div className="mx-auto mb-5 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-sun-100" aria-hidden="true">
          <div className="h-full rounded-full bg-sun-500 transition-all duration-700" style={{ width: `${Math.min(100, ((tries + 1) / (POLLS + 1)) * 100)}%` }} />
        </div>
      )}
      <dl className="mx-auto w-full max-w-sm space-y-2.5 rounded-3xl bg-ink-50/70 p-4 text-sm">
        <Row k="مبلغ" v={<b>{toman(p.amount)}</b>} />
        {isOrder && <Row k="شماره سفارش" v={<span className="ltr font-bold">{p.order_number}</span>} />}
        {p.ref_id && <Row k="کد پیگیری بانک" v={<span className="inline-flex items-center gap-1"><span className="ltr font-bold">{faDigits(p.ref_id)}</span><CopyButton text={p.ref_id} label="" /></span>} />}
        {p.card_pan && <Row k="کارت" v={<span className="ltr">{faDigits(p.card_pan)}</span>} />}
        {p.verified_at && <Row k="زمان" v={faDateTime(p.verified_at)} />}
        <Row k="روش" v={p.gateway === "zarinpal" ? "درگاه زرین‌پال" : p.gateway} />
      </dl>

      {tone === "ok" && isOrder && (
        <ol className="mx-auto mt-6 grid max-w-sm grid-cols-3 gap-2 text-xs">
          {[["check", "پرداخت"], ["bolt", "پردازش"], ["box", "تحویل"]].map(([ic, l], i) => (
            <li key={l} className={`flex flex-col items-center gap-1.5 rounded-2xl p-3 ${i === 0 ? "bg-mint-100 text-mint-600" : "bg-brand-50 text-brand-700"}`}>
              <Icon name={ic} className="h-5 w-5" /><span className="font-bold">{l}</span>
            </li>
          ))}
        </ol>
      )}
      {tone === "ok" && isOrder && <p className="mt-4 text-sm leading-7 text-ink-500">اطلاعات تحویل در صفحهٔ سفارش نمایش داده می‌شود و تغییر وضعیت از طریق اعلان به شما خبر داده خواهد شد.</p>}
      {tone === "cancel" && <Notes items={["سفارش شما هنوز در انتظار پرداخت است و تا پایان مهلت رزرو می‌ماند.", "می‌توانید دوباره پرداخت کنید یا روش پرداخت دیگری (مثل کیف پول) را انتخاب کنید."]} />}
      {tone === "danger" && <Notes items={["اگر مبلغی از حساب شما کسر شده، پس از تأیید بانک به سفارش یا کیف پول شما منظور می‌شود؛ در غیر این صورت ظرف ۷۲ ساعت بازمی‌گردد.", "دلایل رایج: موجودی ناکافی، رمز دوم نادرست، پایان مهلت پرداخت یا محدودیت کارت."]} />}

      <Actions>
        {isOrder ? (
          <>
            {(tone === "cancel" || tone === "danger") && <Link href={`/checkout/${p.order_number}`} className="btn-primary"><Icon name="refresh" className="h-4 w-4" />پرداخت دوباره</Link>}
            <Link href={`/account/orders/${p.order_number}`} className={tone === "ok" ? "btn-primary" : "btn-outline"}>مشاهدهٔ سفارش</Link>
            {tone === "ok" && <Link href="/products" className="btn-outline">ادامهٔ خرید</Link>}
            {tone === "danger" && <Link href={`/account/tickets/new?order=${encodeURIComponent(p.order_number!)}`} className="btn-ghost">پشتیبانی</Link>}
          </>
        ) : (
          <>
            <Link href="/account/wallet" className="btn-primary">کیف پول</Link>
            {tone === "ok" && <Link href="/products" className="btn-outline">خرید با کیف پول</Link>}
          </>
        )}
      </Actions>
    </Shell>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-4 border-b border-dashed border-ink-100 pb-2.5 last:border-0 last:pb-0"><dt className="text-ink-500">{k}</dt><dd>{v}</dd></div>;
}
function Notes({ items }: { items: string[] }) {
  return <ul className="mx-auto mt-5 max-w-sm space-y-2 text-right text-sm leading-7 text-ink-500">{items.map((t) => <li key={t} className="flex gap-2"><Icon name="info" className="mt-1.5 h-4 w-4 shrink-0 text-ink-400" />{t}</li>)}</ul>;
}
function Actions({ children }: { children: React.ReactNode }) {
  return <div className="mt-7 flex flex-wrap justify-center gap-2">{children}</div>;
}

function Shell({ tone, icon, title, subtitle, children }: { tone: Tone; icon: string; title: string; subtitle?: string; children: React.ReactNode }) {
  const c = { ok: "from-mint-500 to-brand-500", wait: "from-sun-400 to-[#ff8a3d]", cancel: "from-ink-400 to-night-600", danger: "from-danger-500 to-bubble-500" }[tone];
  const glow = { ok: "bg-mint-500/20", wait: "bg-sun-400/25", cancel: "bg-ink-300/30", danger: "bg-danger-500/15" }[tone];
  return (
    <div className="mx-auto max-w-xl px-4 py-10 md:py-14">
      <div className="card relative flex flex-col items-center overflow-hidden p-6 text-center md:p-9">
        <div className={`absolute -top-24 h-48 w-72 rounded-full blur-3xl ${glow}`} aria-hidden="true" />
        <span className={`relative grid h-20 w-20 place-items-center rounded-[1.75rem] bg-gradient-to-br text-white shadow-lg ${c} ${tone === "ok" ? "animate-pop" : tone === "wait" ? "animate-pulse" : ""}`}>
          <Icon name={icon} className="h-10 w-10" strokeWidth={2.4} />
        </span>
        <h1 className="relative mt-5 text-2xl font-black">{title}</h1>
        {subtitle && <p className="relative mb-6 mt-2 max-w-sm leading-8 text-ink-500">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

export default function PaymentResultPage() {
  return <Suspense fallback={<PageLoader />}><RequireAuth><Result /></RequireAuth></Suspense>;
}
