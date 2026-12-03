import Link from "next/link";
import { Icon } from "@/components/Icon";

export function HelpCta({ title = "پاسخ خود را پیدا نکردید؟" }: { title?: string }) {
  return (
    <section className="on-dark relative mt-10 overflow-hidden rounded-[2rem] bg-gradient-to-br from-night-800 to-night-950 p-6 text-white md:p-8">
      <div className="absolute -left-10 -top-10 h-40 w-40 rounded-full bg-brand-500/30 blur-3xl" aria-hidden="true" />
      <div className="relative flex flex-wrap items-center gap-5">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/10"><Icon name="chat" className="h-7 w-7" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-black">{title}</h2>
          <p className="mt-1 text-sm text-white/70">پشتیبانی JB Store همهٔ روزهای هفته پاسخ‌گوی شماست.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/support/chat" className="btn-primary">گفتگو با پشتیبانی</Link>
          <Link href="/account/tickets/new" className="rounded-2xl bg-white/10 px-5 py-3 text-sm font-bold transition hover:bg-white/20">ثبت تیکت</Link>
        </div>
      </div>
    </section>
  );
}
