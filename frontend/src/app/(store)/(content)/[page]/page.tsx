import { notFound } from "next/navigation";
import { serverGet } from "@/lib/server";

const ALLOWED = ["about", "terms", "privacy", "faq"] as const;
type Props = { params: Promise<{ page: string }> };
type Page = { key: string; content: { title: string; body: string } | string };

export function generateStaticParams() {
  return ALLOWED.map((page) => ({ page }));
}
export const dynamicParams = false;

async function load(key: string) {
  if (!(ALLOWED as readonly string[]).includes(key)) return null;
  const r = await serverGet<Page>(`/pages/${key}`, 120);
  if (!r) return null;
  const c = r.data.content;
  return typeof c === "string" ? { title: key, body: c } : c;
}

export async function generateMetadata({ params }: Props) {
  const { page } = await params;
  const c = await load(page);
  return { title: c?.title || "صفحه" };
}

export default async function ContentPage({ params }: Props) {
  const { page } = await params;
  const c = await load(page);
  if (!c) notFound();
  const blocks = c.body.split(/\n\s*\n/);
  return (
    <div className="mx-auto max-w-3xl px-3 py-8 md:px-4 md:py-10">
      <h1 className="mb-8 text-3xl font-black">{c.title}</h1>
      <article className="card prose-fa p-6 md:p-10">
        {page === "faq" ? (
          <div className="space-y-3">
            {blocks.map((b, i) => {
              const [q, ...rest] = b.trim().split("\n");
              return (
                <details key={i} className="clay-in group px-5 py-4 transition open:bg-white open:shadow-[var(--shadow-soft)]" open={i === 0}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-extrabold text-ink-900">
                    {q}<span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-100 text-xl text-brand-700 transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 leading-8 text-ink-600">{rest.join(" ")}</p>
                </details>
              );
            })}
          </div>
        ) : (
          blocks.map((b, i) => {
            const lines = b.trim().split("\n");
            if (lines[0].startsWith("## ")) {
              return <section key={i}><h2>{lines[0].slice(3)}</h2>{lines.slice(1).map((l, j) => <p key={j}>{l}</p>)}</section>;
            }
            return lines.map((l, j) => <p key={`${i}-${j}`}>{l}</p>);
          })
        )}
      </article>
    </div>
  );
}
