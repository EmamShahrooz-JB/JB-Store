import Link from "next/link";
import { Icon } from "./Icon";

/** Shared full-page state (403, offline, maintenance, payment errors…): one visual language for every error page. */
export function StatusScreen({ code, icon, tone = "brand", title, text, children }: {
  code?: string; icon: string; tone?: "brand" | "danger" | "sun" | "mint"; title: string; text?: React.ReactNode; children?: React.ReactNode;
}) {
  const g = { brand: "from-brand-500 to-bubble-500", danger: "from-danger-500 to-bubble-500", sun: "from-sun-400 to-[#ff8a3d]", mint: "from-mint-500 to-brand-500" }[tone];
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-16 text-center md:py-24">
      <div className="relative">
        {code && <div className="animate-float text-[7.5rem] font-black leading-none text-gradient drop-shadow-[0_18px_16px_rgb(101_66_245/0.3)]">{code}</div>}
        <span className={`clay-icon ${code ? "absolute -right-6 top-2 h-14 w-14" : "h-20 w-20"} animate-float-rev bg-gradient-to-br ${g} text-white`}><Icon name={icon} className={code ? "h-7 w-7" : "h-9 w-9"} /></span>
      </div>
      <h1 className="mt-5 text-2xl font-black md:text-3xl">{title}</h1>
      {text && <div className="mt-3 max-w-md leading-8 text-ink-500">{text}</div>}
      {children && <div className="mt-8 flex flex-wrap justify-center gap-3">{children}</div>}
      <p className="mt-10 text-xs text-ink-400">مشکل ادامه دارد؟ <Link href="/feedback?type=bug" className="font-bold text-brand-700">گزارش مشکل</Link> یا <Link href="/help" className="font-bold text-brand-700">مرکز راهنما</Link></p>
    </div>
  );
}
