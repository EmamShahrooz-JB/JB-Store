"use client";
import { useRef } from "react";
import { Icon } from "@/components/Icon";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { useAction } from "./kit";

/** URL field with an "upload" button (stores into the public media folder) and a live preview. */
export function MediaInput({ value, onChange, label = "تصویر", aspect = "aspect-video" }: { value: string; onChange: (v: string) => void; label?: string; aspect?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const { run, busy } = useAction();
  const upload = async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    const r = await run(() => api<{ url: string }>("/admin/files", { form }), "تصویر بارگذاری شد.");
    if (r) onChange(r.url);
  };
  return (
    <div className="flex items-start gap-3">
      <div className={`grid w-24 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-ink-200 bg-ink-50 ${aspect}`}>
        {value
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={value} alt="" className="h-full w-full object-cover" />
          : <Icon name="file" className="h-6 w-6 text-ink-300" />}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <input className="input ltr text-left" value={value} onChange={(e) => onChange(e.target.value)} placeholder="/uploads/media/... یا https://..." aria-label={label} maxLength={500} />
        <div className="flex gap-2">
          <button type="button" className="btn-outline h-9 text-xs" disabled={busy} onClick={() => ref.current?.click()}>
            {busy ? <Spinner className="h-4 w-4" /> : <Icon name="paperclip" className="h-4 w-4" />} بارگذاری
          </button>
          {value && <button type="button" className="btn-ghost h-9 text-xs text-ink-500" onClick={() => onChange("")}>حذف</button>}
        </div>
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
      </div>
    </div>
  );
}
