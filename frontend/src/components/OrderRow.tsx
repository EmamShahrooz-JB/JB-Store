import Link from "next/link";
import type { Order } from "@/lib/types";
import { faDate, faDigits, toman } from "@/lib/format";
import { StatusBadge } from "./ui";

export function OrderRow({ o }: { o: Order }) {
  return (
    <Link href={`/account/orders/${o.number}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 transition hover:bg-ink-50">
      <span className="ltr min-w-36 font-bold">{o.number}</span>
      <span className="text-sm text-ink-500">{faDate(o.created_at)}</span>
      <span className="text-sm text-ink-500">{o.items ? `${faDigits(o.items.length)} قلم` : ""}</span>
      <span className="mr-auto font-bold">{toman(o.total)}</span>
      <StatusBadge status={o.status} label={o.status_label} />
    </Link>
  );
}
