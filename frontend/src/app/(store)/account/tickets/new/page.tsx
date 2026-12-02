"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/providers";
import { PageLoader, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import type { Ticket } from "@/lib/types";
import { useApi } from "@/lib/useApi";

const PRIORITY_FA: Record<string, string> = { low: "کم", normal: "معمولی", high: "زیاد", urgent: "فوری" };

function NewTicket() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const meta = useApi<{ categories: Record<string, string>; priorities: string[] }>("/tickets/meta");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState(sp.get("order") ? "order" : "general");
  const [priority, setPriority] = useState("normal");
  const [order, setOrder] = useState(sp.get("order") || "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (file && file.size > 5 * 1024 * 1024) { toast("error", "حجم فایل حداکثر ۵ مگابایت است."); return; }
    const fd = new FormData();
    fd.set("subject", subject.trim());
    fd.set("body", body.trim());
    fd.set("category", category);
    fd.set("priority", priority);
    if (order.trim()) fd.set("order_number", order.trim());
    if (file) fd.set("attachment", file);
    setBusy(true);
    try {
      const t = await api<Ticket>("/tickets", { form: fd });
      toast("success", "تیکت ثبت شد.");
      router.replace(`/account/tickets/${t.number}`);
    } catch (err) {
      toast("error", (err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="mb-5 text-2xl font-black">ارسال تیکت جدید</h1>
      <form onSubmit={submit} className="card space-y-4 p-5 md:p-6">
        <div>
          <label className="label" htmlFor="subj">موضوع</label>
          <input id="subj" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} required minLength={3} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="cat">دسته</label>
            <select id="cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {Object.entries(meta.data?.categories || { general: "عمومی" }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="pri">اولویت</label>
            <select id="pri" className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
              {(meta.data?.priorities || ["normal"]).map((p) => <option key={p} value={p}>{PRIORITY_FA[p] || p}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="ord">شماره سفارش (اختیاری)</label>
            <input id="ord" className="input ltr" value={order} onChange={(e) => setOrder(e.target.value)} maxLength={24} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="body">متن پیام</label>
          <textarea id="body" className="input h-40 resize-y py-3 leading-7" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} required minLength={5} />
        </div>
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-ink-200 p-4 text-sm text-ink-500 hover:border-brand-400">
          <Icon name="paperclip" className="h-5 w-5" />
          <span className="flex-1 truncate">{file ? file.name : "پیوست فایل (تصویر یا PDF، حداکثر ۵ مگابایت)"}</span>
          <input type="file" className="hidden" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </label>
        <button className="btn-primary h-12 w-full sm:w-auto sm:px-10" disabled={busy}>{busy ? <Spinner /> : <><Icon name="send" className="h-4 w-4" /> ارسال تیکت</>}</button>
      </form>
    </div>
  );
}

export default function NewTicketPage() {
  return <Suspense fallback={<PageLoader />}><NewTicket /></Suspense>;
}
