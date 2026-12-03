import { getProfile } from "@/lib/auth";
import { csvResponse, toCsv } from "@/lib/csv";
import { istDateTime } from "@/lib/format";
import { parseRange } from "@/lib/range";
import { getSalesmanOrders, isUuid, parseStatus } from "../data";

export async function GET(req: Request, { params }: RouteContext<"/admin/salesmen/[id]/orders.csv">) {
  const profile = await getProfile();
  if (!profile?.active || profile.role !== "admin") return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });

  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const range = parseRange(sp);
  const rows = await getSalesmanOrders(id, range, parseStatus(sp.status), 5000);
  if (!rows) return new Response("Could not export orders", { status: 500 });

  const body = toCsv(rows, [
    { header: "Order no", value: (r) => r.order_no },
    { header: "Date (IST)", value: (r) => istDateTime(r.created_at) },
    { header: "Shop", value: (r) => r.shop },
    { header: "Status", value: (r) => r.status },
    { header: "Items", value: (r) => r.items },
    { header: "Total (INR)", value: (r) => Number(r.total).toFixed(2) },
  ]);
  return csvResponse(body, `orders-${range.from}-${range.to}.csv`);
}
