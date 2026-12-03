"use client";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";

/** Live connectivity indicator: warns when the device goes offline and confirms when it's back. */
export function ConnectionBanner() {
  const [state, setState] = useState<"online" | "offline" | "back">("online");
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const off = () => { clearTimeout(t); setState("offline"); };
    const on = () => { setState("back"); t = setTimeout(() => setState("online"), 3000); };
    if (!navigator.onLine) setState("offline");
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => { window.removeEventListener("offline", off); window.removeEventListener("online", on); clearTimeout(t); };
  }, []);
  if (state === "online") return null;
  return (
    <div role="status" className={`on-dark animate-pop fixed inset-x-0 top-3 z-[120] mx-auto flex w-fit max-w-[92vw] items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold shadow-xl ${state === "offline" ? "bg-night-900 text-white" : "bg-mint-500 text-night-900"}`}>
      <Icon name={state === "offline" ? "alert" : "check"} className="h-4 w-4" />
      {state === "offline" ? "اتصال اینترنت قطع است؛ تغییرات پس از اتصال ذخیره می‌شوند." : "اتصال دوباره برقرار شد."}
    </div>
  );
}
