import { headings } from "@/components/RichText";

/** "On this page" list built from the ## / ### headings of a content body. */
export function Toc({ body, title = "در این صفحه" }: { body: string; title?: string }) {
  const hs = headings(body);
  if (hs.length < 2) return null;
  return (
    <nav aria-label={title} className="card p-4">
      <p className="mb-2 text-xs font-extrabold text-ink-400">{title}</p>
      <ol className="space-y-1 text-sm">
        {hs.map((h) => (
          <li key={h.id} className={h.level === 3 ? "pr-4" : ""}>
            <a href={`#${h.id}`} className="block rounded-lg px-2 py-1.5 text-ink-600 transition hover:bg-brand-50 hover:text-brand-700">{h.text}</a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
