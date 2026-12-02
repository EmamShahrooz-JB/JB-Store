import Link from "next/link";
import { Fragment } from "react";

/**
 * Safe renderer for the store's lightweight content markup (pages, blog). Never injects HTML.
 *   blank line = new block · "## " / "### " headings · "- " bullets · "1. " numbered · "> " note
 *   "---" divider · "![alt](url)" image · inline **bold** and [text](url) (only "/…" or "https://…").
 */
export type Block =
  | { t: "h2" | "h3"; text: string; id: string }
  | { t: "p" | "note"; lines: string[] }
  | { t: "ul" | "ol"; items: string[] }
  | { t: "img"; alt: string; src: string }
  | { t: "hr" };

const SAFE = /^(\/(?!\/)\S*|https:\/\/\S+)$/;

export function slugId(text: string, i: number): string {
  const s = text.trim().replace(/[\s\u200c]+/g, "-").replace(/[^\p{L}\p{N}-]/gu, "").slice(0, 60);
  return `s-${i}-${s}`;
}

export function parseBlocks(body: string): Block[] {
  const out: Block[] = [];
  let h = 0;
  for (const raw of (body || "").replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = raw.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
    if (!lines.length) continue;
    let buf: string[] = [];
    const flush = () => { if (buf.length) { out.push({ t: "p", lines: buf }); buf = []; } };
    let i = 0;
    while (i < lines.length) {
      const l = lines[i].trim();
      if (l.startsWith("### ") || l.startsWith("## ")) {
        flush();
        const t = l.startsWith("### ") ? "h3" : "h2";
        const text = l.replace(/^#{2,3}\s+/, "");
        out.push({ t, text, id: slugId(text, h++) });
        i++;
      } else if (l === "---") {
        flush(); out.push({ t: "hr" }); i++;
      } else if (/^!\[[^\]]*\]\([^)]+\)$/.test(l)) {
        flush();
        const m = l.match(/^!\[([^\]]*)\]\(([^)]+)\)$/)!;
        if (SAFE.test(m[2])) out.push({ t: "img", alt: m[1], src: m[2] });
        i++;
      } else if (/^[-•]\s+/.test(l) || /^[0-9۰-۹]+[.)]\s+/.test(l)) {
        flush();
        const ordered = !/^[-•]\s+/.test(l);
        const re = ordered ? /^[0-9۰-۹]+[.)]\s+/ : /^[-•]\s+/;
        const items: string[] = [];
        while (i < lines.length && re.test(lines[i].trim())) items.push(lines[i++].trim().replace(re, ""));
        out.push({ t: ordered ? "ol" : "ul", items });
      } else if (l.startsWith("> ")) {
        flush();
        const note: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) note.push(lines[i++].trim().replace(/^>\s?/, ""));
        out.push({ t: "note", lines: note });
      } else {
        buf.push(l); i++;
      }
    }
    flush();
  }
  return out;
}

export function headings(body: string): { id: string; text: string; level: 2 | 3 }[] {
  return parseBlocks(body).flatMap((b) => (b.t === "h2" || b.t === "h3" ? [{ id: b.id, text: b.text, level: b.t === "h2" ? 2 as const : 3 as const }] : []));
}

/** Plain text (for search, excerpts and meta descriptions). */
export function plainText(body: string): string {
  return (body || "").replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*/g, "").replace(/^(#{2,3}|[-•>]|\d+[.)])\s+/gm, "").replace(/\s+/g, " ").trim();
}

function Inline({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<strong key={k++}>{m[1]}</strong>);
    else if (SAFE.test(m[3])) {
      parts.push(m[3].startsWith("/")
        ? <Link key={k++} href={m[3]}>{m[2]}</Link>
        : <a key={k++} href={m[3]} target="_blank" rel="noopener noreferrer nofollow">{m[2]}</a>);
    } else parts.push(m[2]);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

export function RichText({ body, className = "" }: { body: string; className?: string }) {
  const blocks = parseBlocks(body);
  return (
    <div className={`prose-fa rich ${className}`}>
      {blocks.map((b, i) => {
        switch (b.t) {
          case "h2": return <h2 key={i} id={b.id} className="scroll-mt-28">{b.text}</h2>;
          case "h3": return <h3 key={i} id={b.id} className="scroll-mt-28">{b.text}</h3>;
          case "hr": return <hr key={i} />;
          case "img":
            // eslint-disable-next-line @next/next/no-img-element
            return <figure key={i}><img src={b.src} alt={b.alt} loading="lazy" className="w-full rounded-2xl" />{b.alt && <figcaption>{b.alt}</figcaption>}</figure>;
          case "ul": return <ul key={i}>{b.items.map((x, j) => <li key={j}><Inline text={x} /></li>)}</ul>;
          case "ol": return <ol key={i}>{b.items.map((x, j) => <li key={j}><Inline text={x} /></li>)}</ol>;
          case "note":
            return (
              <aside key={i} className="rich-note">
                {b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}<Inline text={l} /></Fragment>)}
              </aside>
            );
          default:
            return <p key={i}>{b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}<Inline text={l} /></Fragment>)}</p>;
        }
      })}
    </div>
  );
}
