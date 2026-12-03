import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { inr, istDateTime } from "@/lib/format";
import { PRINT_CSS } from "../_ui";
import { PrintButton } from "../PrintButton";
import { getOrders, parseIds } from "../data";

export default async function Page({ searchParams }: PageProps<"/admin/orders/run-sheet">) {
  await requireRole("admin");
  const ids = parseIds((await searchParams).ids);
  const orders = await getOrders(ids);
  const boxes = orders.reduce((s, o) => s + (o.box_count ?? 0), 0);
  const amount = orders.reduce((s, o) => s + o.grand_total, 0);
  const vehicles = [...new Set(orders.map((o) => o.vehicle_no).filter(Boolean))].join(", ");
  const drivers = [...new Set(orders.map((o) => o.driver_name).filter(Boolean))].join(", ");
  const th = "border border-black/50 px-2 py-1 text-left font-semibold";
  const td = "border border-black/50 px-2 py-1.5 align-top";

  return (
    <main className="min-h-screen bg-[#F6F8FA] py-6 print:bg-white print:py-0">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[297mm] items-center justify-between px-4">
        <Link href="/admin/orders?tab=ready" className="text-[13px] text-primary hover:underline">← Orders</Link>
        {orders.length > 0 && <PrintButton />}
      </div>
      <article className="print-sheet mx-auto max-w-[297mm] bg-white p-[10mm] text-[12px] text-black shadow-sm">
        {orders.length === 0 ? (
          <p className="py-10 text-center">No orders selected. Choose orders on the board and use “Run sheet”.</p>
        ) : (
          <>
            <h1 className="text-lg font-bold">Delivery run sheet</h1>
            <p className="mb-3">
              Vehicle: {vehicles || "__________"} · Driver: {drivers || "__________"} · {orders.length} stop(s) · {boxes} box(es) · {inr(amount)} · printed {istDateTime(new Date())} IST
            </p>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>Stop</th><th className={th}>Shop</th><th className={th}>Address</th><th className={th}>Phone</th>
                  <th className={`${th} text-right`}>Boxes</th><th className={th}>Invoice</th><th className={`${th} text-right`}>Amount</th>
                  <th className={`${th} w-40`}>Signature</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o, n) => (
                  <tr key={o.id} className="h-14">
                    <td className={`${td} tabular-nums`}>{n + 1}</td>
                    <td className={td}><span className="font-semibold">{o.customer.shop_name}</span><br />#{o.order_no}</td>
                    <td className={td}>{o.customer.address ?? "-"}</td>
                    <td className={`${td} tabular-nums`}>{o.customer.phone ?? "-"}</td>
                    <td className={`${td} text-right tabular-nums`}>{o.box_count ?? "-"}</td>
                    <td className={td}>{o.invoice?.invoice_no ?? "-"}</td>
                    <td className={`${td} text-right tabular-nums`}>{inr(o.grand_total)}</td>
                    <td className={td} />
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-6">Driver signature: ______________ &nbsp;&nbsp; Checked by: ______________</p>
          </>
        )}
      </article>
    </main>
  );
}
