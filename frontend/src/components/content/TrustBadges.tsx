import { Icon } from "@/components/Icon";
import type { Trust } from "@/lib/pages";

/** Official trust seals configured by the owner (issuer URLs are validated server-side). */
export function TrustBadges({ trust, compact = false }: { trust: Trust; compact?: boolean }) {
  const seals = [
    trust.enamad_link && { href: trust.enamad_link, img: trust.enamad_image, label: "نماد اعتماد الکترونیکی" },
    trust.samandehi_link && { href: trust.samandehi_link, img: trust.samandehi_image, label: "نشان ملی ثبت (ساماندهی)" },
    trust.zarinpal_link && { href: trust.zarinpal_link, img: undefined, label: "تأییدیهٔ درگاه زرین‌پال" },
  ].filter(Boolean) as { href: string; img?: string; label: string }[];
  if (compact) {
    if (!seals.length) return null;
    return (
      <div className="flex flex-wrap items-center gap-3">
        {seals.map((s) => (
          <a key={s.href} href={s.href} target="_blank" rel="noopener" referrerPolicy="origin" title={s.label}
            className="grid h-20 w-20 place-items-center rounded-2xl bg-surface p-1.5 ring-1 ring-ink-100 transition hover:-translate-y-0.5 hover:shadow-md">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.img ? <img src={s.img} alt={s.label} referrerPolicy="origin" className="max-h-full max-w-full" loading="lazy" /> : <Icon name="badge" className="h-8 w-8 text-brand-600" />}
          </a>
        ))}
      </div>
    );
  }
  return (
    <section className="mb-8 rounded-3xl bg-gradient-to-br from-brand-50 to-surface p-5 ring-1 ring-brand-100 md:p-6">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-black"><Icon name="badge" className="h-5 w-5 text-brand-600" />نمادها و مجوزها</h2>
      {seals.length ? (
        <div className="flex flex-wrap gap-4">
          {seals.map((s) => (
            <a key={s.href} href={s.href} target="_blank" rel="noopener" referrerPolicy="origin"
              className="flex w-40 flex-col items-center gap-2 rounded-2xl bg-surface p-4 text-center text-xs font-bold text-ink-600 ring-1 ring-ink-100 transition hover:-translate-y-0.5 hover:shadow-md">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s.img ? <img src={s.img} alt={s.label} referrerPolicy="origin" className="h-24 object-contain" loading="lazy" /> : <span className="grid h-24 place-items-center"><Icon name="badge" className="h-12 w-12 text-brand-600" /></span>}
              {s.label}
            </a>
          ))}
        </div>
      ) : (
        <p className="text-sm leading-7 text-ink-500">نمادهای رسمی پس از صدور، در همین بخش و در پایین همهٔ صفحات نمایش داده می‌شوند.</p>
      )}
      {(trust.business_name || trust.registration_no) && (
        <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          {trust.business_name && <div className="rounded-xl bg-surface px-4 py-2.5 ring-1 ring-ink-100"><dt className="text-xs text-ink-400">نام کسب‌وکار</dt><dd className="font-bold">{trust.business_name}</dd></div>}
          {trust.registration_no && <div className="rounded-xl bg-surface px-4 py-2.5 ring-1 ring-ink-100"><dt className="text-xs text-ink-400">شماره ثبت / شناسه</dt><dd className="ltr text-right font-bold">{trust.registration_no}</dd></div>}
        </dl>
      )}
    </section>
  );
}
