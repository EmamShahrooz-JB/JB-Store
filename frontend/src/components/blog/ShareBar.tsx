"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/providers";

export function ShareBar({ title }: { title: string }) {
  const toast = useToast();
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(window.location.href.split("#")[0]), []);
  const enc = encodeURIComponent;
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title, url }); } catch { /* cancelled */ }
      return;
    }
    await navigator.clipboard?.writeText(url).catch(() => {});
    toast("success", "پیوند مقاله کپی شد");
  };
  const btn = "grid h-10 w-10 place-items-center rounded-xl bg-surface text-ink-600 ring-1 ring-ink-100 transition hover:-translate-y-0.5 hover:text-brand-700";
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-bold text-ink-400">اشتراک‌گذاری</span>
      <a className={btn} href={`https://t.me/share/url?url=${enc(url)}&text=${enc(title)}`} target="_blank" rel="noopener noreferrer" aria-label="اشتراک در تلگرام"><Icon name="telegram" className="h-5 w-5" /></a>
      <a className={btn} href={`https://wa.me/?text=${enc(title + " " + url)}`} target="_blank" rel="noopener noreferrer" aria-label="اشتراک در واتس‌اپ"><Icon name="chat" className="h-5 w-5" /></a>
      <button className={btn} onClick={share} aria-label="کپی یا اشتراک پیوند"><Icon name="share" className="h-5 w-5" /></button>
    </div>
  );
}
