import type { NextRequest } from "next/server";
import { getProfile } from "@/lib/auth";
import { csvResponse, toCsv } from "@/lib/csv";
import { istDate } from "@/lib/format";
import { getStock, parseFilters, type StockRow } from "../_lib/data";

export async function GET(req: NextRequest) {
  const profile = await getProfile();
  if (!profile || !profile.active) return new Response("Unauthorised", { status: 401 });
  if (profile.role !== "inventory" && profile.role !== "admin") return new Response("Forbidden", { status: 403 });

  const filters = parseFilters(Object.fromEntries(req.nextUrl.searchParams));
  let rows: StockRow[];
  try {
    rows = await getStock(filters);
  } catch (err) {
    console.error("stock.csv export failed", err);
    return new Response("Could not export stock", { status: 500 });
  }

  const body = toCsv(rows, [
    { header: "SKU", value: (r) => r.sku },
    { header: "Product", value: (r) => r.name },
    { header: "Category", value: (r) => r.category },
    { header: "Unit", value: (r) => r.unit },
    { header: "Active", value: (r) => (r.active ? "yes" : "no") },
    { header: "On hand", value: (r) => r.on_hand },
    { header: "Reserved", value: (r) => r.reserved },
    { header: "Available", value: (r) => r.available },
    { header: "Reorder level", value: (r) => r.reorder_level },
    { header: "Status", value: (r) => r.status },
  ]);
  return csvResponse(body, `stock-${istDate()}.csv`);
}
