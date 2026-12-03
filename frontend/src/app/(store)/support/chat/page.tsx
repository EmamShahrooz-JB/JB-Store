"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { useSession, useToast } from "@/components/providers";
import { Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { faqItems, norm } from "@/lib/pages";
import type { Ticket } from "@/lib/types";

type Msg = { from: "me" | "bot"; text: string; link?: { href: string; label: string }; at: number };
const STOP = new Set(["از", "به", "با", "در", "که", "را", "و", "یا", "این", "آن", "چه", "چی", "چطور", "چگونه", "آیا", "من", "است", "هست", "می", "کنم", "کرد", "شود", "برای", "تا", "بشه", "میشه", "شده", "دارم", "باید", "هم", "یک", "اگر", "سلام", "لطفا", "ممنون"]);
// Colloquial phrasing -> the words the help texts actually use.
const SYN: Record<string, string[]> = {
  "چقدر": ["زمان"], "طول": ["زمان"], "کی": ["زمان"], "مدت": ["زمان"], "کشد": ["زمان"], "دیر": ["زمان", "تحویل"],
  "برگشت": ["بازگشت"], "پس": ["بازگشت"], "ریفاند": ["بازگشت", "بازپرداخت"], "مرجوع": ["بازگشت"], "پول": ["مبلغ", "وجه"], "برنمیگرده": ["مبلغ", "گردد"], "برنگشت": ["مبلغ", "گردد"], "برنگشته": ["مبلغ", "گردد"],
  "شارژ": ["کیف"], "اعتبار": ["کیف"], "کد": ["تحویل"], "نرسید": ["تحویل"], "نیومد": ["تحویل"], "ثبتنام": ["ثبت", "نام"],
  "تلگرام": ["ربات"], "بله": ["ربات"], "امتیاز": ["باشگاه"], "تخفیف": ["کد", "تخفیف"], "لغو": ["لغو"], "کنسل": ["لغو"],
};
/** Light Persian stemmer: plural and possessive/verb endings, applied identically to question and help text. */
function stem(w: string): string {
  let x = w.replace(/(های|ها|هایی)$/, "");
  if (x.length > 3) x = x.replace(/(تان|شان|مان|ام|ات|اش|م|ت|ش|ی)$/, "");
  return x;
}
function tokens(s: string): string[] {
  return norm(s).replace(/[؟?!.,،:؛«»()"]/g, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
}

/** FAQ matcher used when the AI module isn't configured (or for guests): weighted whole-token overlap. */
function matchFaq(q: string, faq: { q: string; a: string }[]) {
  const raw = norm(q).replace(/[؟?!.,،:؛]/g, " ").split(" ").filter(Boolean);
  const words = [...new Set([...tokens(q), ...raw.flatMap((w) => SYN[w] || []).map(stem)])];
  if (!words.length) return null;
  let best: { q: string; a: string; s: number } | null = null;
  for (const f of faq) {
    const tq = new Set(tokens(f.q)), ta = new Set(tokens(f.a));
    const s = words.reduce((acc, w) => acc + (tq.has(w) ? 1 : 0) + (ta.has(w) ? 0.5 : 0), 0);
    if (!best || s > best.s) best = { ...f, s };
  }
  return best && best.s >= Math.max(1.5, words.length * 0.3) ? best : null;
}

export default function SupportChatPage() {
  const { user } = useSession();
  const toast = useToast();
  const [faq, setFaq] = useState<{ q: string; a: string }[]>([]);
  const [ai, setAi] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [handing, setHanding] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ content: { body: string } | string }>("/pages/faq").then((r) => setFaq(faqItems(typeof r.content === "string" ? r.content : r.content.body))).catch(() => {});
    api<{ assistant_enabled?: boolean }>("/tickets/meta").then((m) => setAi(!!m.assistant_enabled)).catch(() => {});
    setMsgs([{ from: "bot", at: Date.now(), text: "سلام! من دستیار پشتیبانی JB Store هستم. سؤال خود دربارهٔ خرید، تحویل، پرداخت یا حساب کاربری را بپرسید. هر زمان خواستید، گفتگو را به کارشناس ارجاع می‌دهم." }]);
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy]);

  const smart = ai && !!user;
  const suggestions = useMemo(() => faq.slice(0, 4).map((f) => f.q), [faq]);

  const send = async (q: string) => {
    q = q.trim();
    if (q.length < 2 || busy) return;
    setText("");
    setMsgs((m) => [...m, { from: "me", text: q, at: Date.now() }]);
    setBusy(true);
    let reply: Msg;
    if (smart) {
      try {
        const r = await api<{ answer: string; note: string }>("/assistant/ask", { method: "POST", body: { question: q.slice(0, 1000) } });
        reply = { from: "bot", text: r.answer, at: Date.now() };
      } catch (e) {
        const hit = matchFaq(q, faq);
        reply = hit ? { from: "bot", text: hit.a, link: { href: "/faq", label: hit.q }, at: Date.now() }
          : { from: "bot", text: e instanceof ApiError && e.status === 429 ? "تعداد سؤال‌ها زیاد شد؛ لطفاً گفتگو را به کارشناس ارجاع دهید." : "در حال حاضر پاسخ خودکار در دسترس نیست. گفتگو را به کارشناس ارجاع دهید.", at: Date.now() };
      }
    } else {
      await new Promise((r) => setTimeout(r, 450));
      const hit = matchFaq(q, faq);
      reply = hit ? { from: "bot", text: hit.a, link: { href: "/faq", label: `از سؤالات متداول: ${hit.q}` }, at: Date.now() }
        : { from: "bot", text: "پاسخ دقیقی برای این سؤال پیدا نکردم. با دکمهٔ «گفتگو با کارشناس» پیام شما برای تیم پشتیبانی ارسال می‌شود.", link: { href: "/help", label: "جستجو در مرکز راهنما" }, at: Date.now() };
    }
    setMsgs((m) => [...m, reply]);
    setBusy(false);
  };

  const handoff = async () => {
    const mine = msgs.filter((m) => m.from === "me");
    if (!mine.length) { toast("info", "ابتدا سؤال خود را بنویسید."); return; }
    setHanding(true);
    const transcript = msgs.slice(1).map((m) => `${m.from === "me" ? "کاربر" : "دستیار"}: ${m.text}`).join("\n\n");
    const fd = new FormData();
    fd.set("subject", `گفتگوی آنلاین: ${mine[0].text}`.slice(0, 200));
    fd.set("body", `این تیکت از گفتگوی آنلاین ساخته شده است.\n\n${transcript}`.slice(0, 5000));
    fd.set("category", "general");
    try {
      const t = await api<Ticket>("/tickets", { form: fd });
      setTicket(t);
      setMsgs((m) => [...m, { from: "bot", at: Date.now(), text: `گفتگو با شمارهٔ ${t.number} برای کارشناس ارسال شد. پاسخ در تیکت و اعلان‌ها به شما اطلاع داده می‌شود.`, link: { href: `/account/tickets/${t.number}`, label: "مشاهدهٔ تیکت" } }]);
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setHanding(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-3 py-6 md:px-4 md:py-8">
      <PageTitle title="پشتیبانی آنلاین" icon="chat" crumbs={[["/help", "مرکز راهنما"]]} subtitle="پاسخ فوری به سؤال‌های رایج و ارجاع گفتگو به کارشناس پشتیبانی." />
      <section className="card flex h-[min(70vh,640px)] flex-col overflow-hidden p-0" aria-label="گفتگو">
        <header className="flex items-center gap-3 border-b border-ink-100 bg-gradient-to-l from-brand-50 to-surface px-4 py-3">
          <span className="relative grid h-11 w-11 place-items-center rounded-2xl bg-brand-solid text-white"><Icon name={smart ? "sparkle" : "chat"} className="h-5 w-5" />
            <span className="absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-full border-2 border-surface bg-mint-500" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-black">{smart ? "دستیار هوشمند JB" : "پاسخ‌گوی خودکار JB"}</p>
            <p className="text-xs text-ink-500">{smart ? "پاسخ با هوش مصنوعی · ارجاع به کارشناس در هر لحظه" : "پاسخ از سؤالات متداول · ارجاع به کارشناس در هر لحظه"}</p>
          </div>
          {ticket ? <Link href={`/account/tickets/${ticket.number}`} className="btn-outline h-10 text-sm">تیکت {ticket.number}</Link>
            : user ? <button onClick={handoff} disabled={handing} className="btn-dark h-10 text-sm">{handing ? <Spinner /> : <><Icon name="users" className="h-4 w-4" />گفتگو با کارشناس</>}</button>
            : <Link href="/login?next=%2Fsupport%2Fchat" className="btn-dark h-10 text-sm">ورود برای ارجاع</Link>}
        </header>
        <div className="flex-1 space-y-3 overflow-y-auto bg-ink-50/50 p-4" aria-live="polite">
          {msgs.map((m, i) => (
            <div key={i} className={`flex ${m.from === "me" ? "justify-start" : "justify-end"}`}>
              <div className={`animate-rise max-w-[85%] rounded-3xl px-4 py-3 text-sm leading-7 ${m.from === "me" ? "rounded-br-lg bg-brand-solid text-white" : "rounded-bl-lg bg-surface text-ink-800 ring-1 ring-ink-100"}`}>
                <p className="whitespace-pre-line">{m.text}</p>
                {m.link && <Link href={m.link.href} className={`mt-2 inline-flex items-center gap-1 text-xs font-bold ${m.from === "me" ? "text-white" : "text-brand-700"}`}><Icon name="link" className="h-3.5 w-3.5" />{m.link.label}</Link>}
              </div>
            </div>
          ))}
          {busy && <div className="flex justify-end"><div className="flex gap-1 rounded-3xl bg-surface px-4 py-4 ring-1 ring-ink-100" aria-label="در حال نوشتن">{[0, 1, 2].map((d) => <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-brand-400" style={{ animationDelay: `${d * 120}ms` }} />)}</div></div>}
          {msgs.length <= 1 && suggestions.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              {suggestions.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full bg-surface px-3.5 py-2 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 transition hover:bg-brand-50">{s}</button>)}
            </div>
          )}
          <div ref={end} />
        </div>
        <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="flex items-center gap-2 border-t border-ink-100 bg-surface p-3">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="سؤال خود را بنویسید…" aria-label="پیام" className="input h-12 flex-1" />
          <button className="btn-primary h-12 w-12 shrink-0 p-0" disabled={busy || text.trim().length < 2} aria-label="ارسال"><Icon name="send" className="h-5 w-5" /></button>
        </form>
      </section>
      <p className="mt-3 text-center text-xs text-ink-400">پاسخ‌های خودکار ممکن است کامل نباشند؛ برای پیگیری سفارش یا مسائل مالی گفتگو را به کارشناس ارجاع دهید.</p>
    </div>
  );
}
