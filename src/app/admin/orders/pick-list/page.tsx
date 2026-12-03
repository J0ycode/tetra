import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { istDateTime } from "@/lib/format";
import { PRINT_CSS } from "../_ui";
import { PrintButton } from "../PrintButton";
import { getOrders, parseIds } from "../data";

export default async function Page({ searchParams }: PageProps<"/admin/orders/pick-list">) {
  await requireRole("admin");
  const ids = parseIds((await searchParams).ids);
  const orders = await getOrders(ids);

  const byProduct = new Map<string, { sku: string; name: string; unit: string; total: number; parts: { no: number; qty: number }[] }>();
  for (const o of orders) {
    for (const i of o.items) {
      const p = byProduct.get(i.product_id) ?? { sku: i.sku, name: i.name, unit: i.unit, total: 0, parts: [] };
      p.total += i.qty;
      p.parts.push({ no: o.order_no, qty: i.qty });
      byProduct.set(i.product_id, p);
    }
  }
  const products = [...byProduct.values()].sort((a, b) => a.sku.localeCompare(b.sku));
  const th = "border border-black/50 px-2 py-1 text-left font-semibold";
  const td = "border border-black/50 px-2 py-1 align-top";

  return (
    <main className="min-h-screen bg-[#F6F8FA] py-6 print:bg-white print:py-0">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-4">
        <Link href="/admin/orders?tab=topack" className="text-[13px] text-primary hover:underline">← Orders</Link>
        {orders.length > 0 && <PrintButton />}
      </div>
      <article className="print-sheet mx-auto max-w-[210mm] bg-white p-[10mm] text-[12px] text-black shadow-sm">
        {orders.length === 0 ? (
          <p className="py-10 text-center">No orders selected. Choose orders on the board and use “Print pick list”.</p>
        ) : (
          <>
            <h1 className="text-lg font-bold">Pick list</h1>
            <p className="mb-3">{orders.length} order(s): {orders.map((o) => `#${o.order_no}`).join(", ")} · printed {istDateTime(new Date())} IST</p>
            <table className="w-full border-collapse">
              <thead>
                <tr><th className={th}>✓</th><th className={th}>SKU</th><th className={th}>Product</th><th className={`${th} text-right`}>Total qty</th><th className={th}>Per order</th></tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.sku}>
                    <td className={`${td} w-8`}><span className="inline-block size-4 border border-black" aria-hidden /></td>
                    <td className={`${td} tabular-nums`}>{p.sku}</td>
                    <td className={td}>{p.name}</td>
                    <td className={`${td} text-right font-semibold tabular-nums`}>{p.total} {p.unit}</td>
                    <td className={td}>{p.parts.map((x) => `#${x.no}: ${x.qty}`).join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {orders.map((o) => (
              <section key={o.id} className="page-break mt-8 print:mt-0">
                <h2 className="text-base font-bold">Packing slip · Order #{o.order_no}</h2>
                <p className="font-semibold">{o.customer.shop_name}</p>
                {o.customer.address && <p>{o.customer.address}</p>}
                {o.customer.phone && <p>Phone: {o.customer.phone}</p>}
                <p className="mb-2">Salesman: {o.salesman} · Ordered {istDateTime(o.created_at)} IST</p>
                <table className="w-full border-collapse">
                  <thead>
                    <tr><th className={th}>SKU</th><th className={th}>Product</th><th className={`${th} text-right`}>Ordered</th><th className={`${th} text-right`}>Picked</th></tr>
                  </thead>
                  <tbody>
                    {o.items.map((i) => (
                      <tr key={i.id}>
                        <td className={`${td} tabular-nums`}>{i.sku}</td>
                        <td className={td}>{i.name}</td>
                        <td className={`${td} text-right tabular-nums`}>{i.qty} {i.unit}</td>
                        <td className={`${td} w-24`} />
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-4">Boxes: ________ &nbsp;&nbsp; Packed by: ______________</p>
              </section>
            ))}
          </>
        )}
      </article>
    </main>
  );
}
