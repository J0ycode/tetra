import "server-only";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { DateRange } from "@/lib/range";
import type { Money } from "../../data";

export const ORDER_STATUSES = ["placed", "needs_review", "confirmed", "packing", "packed", "invoiced", "dispatched", "delivered", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type SalesmanOrder = { id: string; order_no: number; created_at: string; shop: string; status: string; items: number; total: Money };

export function parseStatus(v: unknown): OrderStatus | null {
  return ORDER_STATUSES.find((s) => s === v) ?? null;
}

export const isUuid = (v: unknown): v is string => typeof v === "string" && z.uuid().safeParse(v).success;

export async function getSalesmanOrders(id: string, r: DateRange, status: OrderStatus | null, limit: number) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_salesman_orders", { p_id: id, p_from: r.from, p_to: r.to, p_status: status, p_limit: limit });
  if (error) {
    console.error("admin_salesman_orders", error.message);
    return null;
  }
  return data as SalesmanOrder[];
}
