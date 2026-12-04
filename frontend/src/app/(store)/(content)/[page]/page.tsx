import Link from "next/link";
import { notFound } from "next/navigation";
import { FaqList } from "@/components/content/FaqList";
import { HelpCta } from "@/components/content/HelpCta";
import { Toc } from "@/components/content/Toc";
import { TrustBadges } from "@/components/content/TrustBadges";
import { Icon } from "@/components/Icon";
import { JsonLd } from "@/components/JsonLd";
import { PageTitle } from "@/components/PageTitle";
import { plainText, RichText } from "@/components/RichText";
import { faqItems, HELP_PAGES, LEGAL_PAGES, PAGE_KEYS, pageInfo, type Trust } from "@/lib/pages";
import { serverGet } from "@/lib/server";
import { abs } from "@/lib/site";

type Props = { params: Promise<{ page: string }> };
type Page = { key: string; content: { title: string; body: string } | string; trust?: Trust };

export function generateStaticParams() {
  return PAGE_KEYS.map((page) => ({ page }));
}
export const dynamicParams = false;
export const revalidate = 120;

async function load(key: string) {
  if (!(PAGE_KEYS as string[]).includes(key)) return null;
  const r = await serverGet<Page>(`/pages/${key}`, 120);
  if (!r) return null;
  const c = r.data.content;
  return { ...(typeof c === "string" ? { title: pageInfo(key)?.label || key, body: c } : c), trust: r.data.trust || {} };
}

export async function generateMetadata({ params }: Props) {
  const { page } = await params;
  const c = await load(page);
  if (!c) return { title: "صفحه پیدا نشد", robots: { index: false } };
  const description = page === "faq" ? faqItems(c.body).slice(0, 3).map((x) => x.q).join(" ") : plainText(c.body).slice(0, 160);
  return { title: c.title, description, alternates: { canonical: `/${page}` }, openGraph: { title: c.title, description } };
}

export default async function ContentPage({ params }: Props) {
  const { page } = await params;
  const c = await load(page);
  if (!c) notFound();
  const info = pageInfo(page)!;
  const group = info.group === "legal" ? LEGAL_PAGES : info.group === "help" ? HELP_PAGES : [];
  const crumbs: [string, string][] = info.group === "about" ? [] : [["/help", "مرکز راهنما"]];
  const isFaq = page === "faq";

  return (
    <div className="mx-auto max-w-6xl px-3 py-8 md:px-4 md:py-10">
      {isFaq && (
        <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqItems(c.body).map((x) => ({
          "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) }} />
      )}
      <JsonLd data={{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "خانه", item: abs("/") },
        ...crumbs.map(([href, name], i) => ({ "@type": "ListItem", position: i + 2, name, item: abs(href) })),
        { "@type": "ListItem", position: crumbs.length + 2, name: c.title, item: abs(`/${page}`) },
      ] }} />
      <PageTitle title={c.title} subtitle={info.desc} icon={info.icon} crumbs={crumbs} tone={info.group === "legal" ? "mint" : "brand"} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <article className="card min-w-0 p-5 md:p-9">
          {page === "trust" && <TrustBadges trust={c.trust} />}
          {isFaq ? <FaqList body={c.body} /> : <RichText body={c.body} />}
          {page === "privacy" && (
            <section className="mt-8 border-t border-ink-100 pt-6" aria-labelledby="connection-country-privacy">
              <h2 id="connection-country-privacy" className="text-lg font-extrabold">تشخیص کشور اتصال برای پیشنهاد بهبود تجربه</h2>
              <p className="mt-3 text-sm leading-8 text-ink-600">
                برای نمایش یک پیشنهاد اختیاری دربارهٔ خاموش‌کردن VPN، مرورگر پس از بارگذاری صفحه با سرویس GeoIP کشور‌یابی Country.is ارتباط برقرار می‌کند.
                این سرویس مانند هر مقصد اینترنتی، IP اتصال شما را دریافت می‌کند؛ کوکی‌های فروشگاه، اطلاعات حساب و آدرس صفحه به آن ارسال نمی‌شوند.
                از موقعیت دقیق دستگاه یا GPS استفاده نمی‌کنیم و IP دریافتی را در این قابلیت ذخیره نمی‌کنیم.
                فقط نتیجهٔ کلی تشخیص و وضعیت نمایش پیام در حافظهٔ همان نشست مرورگر نگه‌داری می‌شود.
                نامشخص‌بودن کشور یا در دسترس نبودن سرویس، استفاده از فروشگاه را محدود نمی‌کند.
              </p>
            </section>
          )}
          {page === "cookies" && (
            <section className="mt-8 border-t border-ink-100 pt-6" aria-labelledby="connection-country-storage">
              <h2 id="connection-country-storage" className="text-lg font-extrabold">حافظهٔ نشست برای پیام راهنمای اتصال</h2>
              <p className="mt-3 text-sm leading-8 text-ink-600">
                برای جلوگیری از تکرار پیام اختیاری مربوط به VPN، فقط نتیجهٔ کلی کشور‌یابی و وضعیت نمایش پیام در sessionStorage همان تب ذخیره می‌شود؛
                این داده شامل IP یا شناسهٔ حساب نیست و برای ردیابی بین سایت‌ها استفاده نمی‌شود.
              </p>
            </section>
          )}
        </article>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          {!isFaq && <Toc body={c.body} />}
          {group.length > 0 && (
            <nav className="card p-4" aria-label={info.group === "legal" ? "قوانین" : "راهنما"}>
              <p className="mb-2 text-xs font-extrabold text-ink-400">{info.group === "legal" ? "قوانین و سیاست‌ها" : "راهنمای خرید"}</p>
              <ul className="space-y-1">
                {group.map((g) => (
                  <li key={g.key}>
                    <Link href={`/${g.key}`} aria-current={g.key === page ? "page" : undefined}
                      className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition ${g.key === page ? "bg-brand-solid font-bold text-white shadow-md" : "text-ink-600 hover:bg-brand-50 hover:text-brand-700"}`}>
                      <Icon name={g.icon} className="h-4 w-4 shrink-0" />{g.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <Link href="/help" className="card flex items-center gap-3 p-4 text-sm font-bold text-ink-700 transition hover:-translate-y-0.5 hover:text-brand-700">
            <Icon name="question" className="h-5 w-5 text-brand-600" />همهٔ موضوعات مرکز راهنما
          </Link>
        </aside>
      </div>
      {info.group !== "about" && <HelpCta />}
    </div>
  );
}
