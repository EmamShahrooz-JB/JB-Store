"use client";
import Link from "next/link";
import { Suspense, useCallback } from "react";
import { RequirePerm, useAdmin } from "@/components/admin/AdminRoot";
import { DataTable, ErrorLine, Loading, Money, PageHeader, Pager, Panel, SearchBox, Select, Toggle, qs, useAction, useAdminData, useUrlFilters } from "@/components/admin/kit";
import { Icon } from "@/components/Icon";
import { api } from "@/lib/api";
import { faDigits } from "@/lib/format";

type Row = { id: number; slug: string; title: string; image_url: string | null; category: { name: string } | null; price: string | null; unit_cost_toman: string | null;
  status: string; is_visible: boolean; is_featured: boolean; fulfillment_type: string; stock: number | null; sales_count: number; price_error: string | null; deleted: boolean };
type Cat = { id: number; name: string };

export default function ProductsPage() {
  return <RequirePerm perm={["products.manage"]}><Suspense fallback={<Loading />}><Products /></Suspense></RequirePerm>;
}

function Products() {
  const { href } = useAdmin();
  const [f, set] = useUrlFilters(["q", "status", "category_id", "include_deleted", "page"] as const);
  const { data, meta, error, loading, reload, setData } = useAdminData<Row[]>(`/admin/products${qs({ q: f.q, status: f.status, category_id: f.category_id, include_deleted: f.include_deleted, page: f.page || 1, page_size: 25 })}`);
  const { data: cats } = useAdminData<Cat[]>("/admin/categories");
  const { run } = useAction();
  const onQ = useCallback((q: string) => set({ q }), [set]);

  const patch = async (r: Row, body: Partial<Pick<Row, "status" | "is_visible" | "is_featured">>) => {
    const prev = data;
    setData((rows) => rows && rows.map((x) => (x.id === r.id ? { ...x, ...body } : x))); // optimistic
    if (!(await run(() => api(`/admin/products/${r.id}`, { method: "PATCH", body })))) setData(prev);
  };

  return (
    <>
      <PageHeader title="محصولات" subtitle="قیمت فروش به‌صورت خودکار از بهای ارزی، نرخ ارز و سود محاسبه می‌شود"
        actions={<Link href={href("/products/new")} className="btn-primary h-10"><Icon name="plus" className="h-4 w-4" />محصول جدید</Link>} />
      <Panel pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-4">
          <SearchBox value={f.q} onChange={onQ} placeholder="عنوان یا نامک" />
          <Select label="وضعیت" value={f.status} onChange={(status) => set({ status })} options={[["", "همه"], ["active", "فعال"], ["inactive", "غیرفعال"]]} />
          <Select label="دسته" value={f.category_id} onChange={(category_id) => set({ category_id })} options={[["", "همه دسته‌ها"], ...(cats || []).map((c) => [String(c.id), c.name] as [string, string])]} />
          <Toggle checked={f.include_deleted === "true"} onChange={(v) => set({ include_deleted: v ? "true" : "" })} label="نمایش حذف‌شده‌ها" />
        </div>
        {error ? <div className="p-4"><ErrorLine text={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : (
          <>
            <DataTable rows={data || []} rowKey={(r) => r.id} onRowHref={(r) => href(`/products/${r.id}`)} empty="محصولی یافت نشد."
              cols={[
                { key: "t", label: "محصول", render: (r) => <span className={r.deleted ? "line-through opacity-60" : ""}>{r.title}</span> },
                { key: "c", label: "دسته", render: (r) => <span className="whitespace-nowrap text-xs text-ink-500">{r.category?.name || "—"}</span> },
                { key: "p", label: "قیمت فروش", render: (r) => (r.price_error ? <span className="text-xs text-danger-600" title={r.price_error}>خطای قیمت</span> : <Money v={r.price} />) },
                { key: "k", label: "بها (تومان)", render: (r) => <span className="text-xs text-ink-500"><Money v={r.unit_cost_toman} unit={false} /></span> },
                { key: "f", label: "تأمین", render: (r) => <span className="text-xs">{r.fulfillment_type === "provider" ? "تأمین‌کننده" : "دستی"}</span> },
                { key: "s", label: "موجودی", render: (r) => (r.stock === null ? <span className="text-xs text-ink-400">نامحدود</span> : <span className={r.stock <= 3 ? "font-bold text-danger-600" : ""}>{faDigits(r.stock)}</span>) },
                { key: "sc", label: "فروش", render: (r) => faDigits(r.sales_count) },
                { key: "a", label: "فعال", className: "!px-1.5", render: (r) => <Toggle checked={r.status === "active"} disabled={r.deleted} onChange={(v) => patch(r, { status: v ? "active" : "inactive" })} label="" ariaLabel={`فعال بودن — ${r.title}`} /> },
                { key: "v", label: "نمایش", className: "!px-1.5", render: (r) => <Toggle checked={r.is_visible} disabled={r.deleted} onChange={(v) => patch(r, { is_visible: v })} label="" ariaLabel={`نمایش در فروشگاه — ${r.title}`} /> },
                { key: "fe", label: "ویژه", className: "!px-1.5", render: (r) => <Toggle checked={r.is_featured} disabled={r.deleted} onChange={(v) => patch(r, { is_featured: v })} label="" ariaLabel={`محصول ویژه — ${r.title}`} /> },
              ]} />
            <Pager meta={meta} onPage={(p) => set({ page: String(p) })} />
          </>
        )}
      </Panel>
    </>
  );
}
