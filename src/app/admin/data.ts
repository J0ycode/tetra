import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { addDays, istDate } from "@/lib/format";
import type { DateRange } from "@/lib/range";

export type Money = number | string;

export type AdminDashboard = {
  kpis: {
    sales: Money; sales_prev: Money; orders: number; orders_prev: number; sales_today: Money; orders_today: number;
    needs_review: number; receivables: Money; receivable_customers: number; over_limit: number; collections: Money; collections_prev: Money;
  };
  pipeline: Record<string, number>;
  trend: { date: string; sales: Money; orders: number }[];
  needs_review: { id: string; order_no: number; shop: string; salesman: string | null; total: Money; created_at: string }[];
  short_skus: { id: string; name: string; sku: string; on_hand: number; demand: number; orders: number; shortfall: number }[];
  over_limit: { id: string; shop: string; phone: string | null; outstanding: Money; credit_limit: Money; excess: Money }[];
  top_products: { id: string; name: string; unit: string; qty: number; value: Money }[];
  top_customers: { id: string; shop: string; orders: number; value: Money }[];
  salesmen: SalesmanRow[];
  low_stock: { id: string; name: string; sku: string; available: number; reorder_level: number }[];
  ageing: { d0_15: Money; d16_30: Money; d31_60: Money; d60_plus: Money };
  overdue: { id: string; shop: string; phone: string | null; credit_days: number; overdue: Money; oldest_days: number }[];
  payments: PaymentRow[];
  payments_today: Record<string, Money>;
};

export type SalesmanRow = {
  id: string; name: string; orders: number; value: Money; orders_today: number; value_today: Money;
  customers_ordered: number; customers_assigned: number; collections: Money; outstanding: Money; needs_review: number;
};

export type PaymentRow = {
  id: string; received_at: string; amount: Money; mode: string; reference: string | null; customer_id: string; shop: string; received_by: string | null;
  voided_at?: string | null; void_reason?: string | null;
};

/** Trend window: the selected range when it spans 7–92 days, otherwise the last 14 days to its end. */
export function trendWindow(r: DateRange): { from: string; to: string } {
  const days = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86400000) + 1;
  if (days >= 7 && days <= 92) return { from: r.from, to: r.to };
  const to = r.to > istDate() ? istDate() : r.to;
  return { from: addDays(to, -13), to };
}

export const getAdminDashboard = cache(async (r: DateRange) => {
  const supabase = await createClient();
  const t = trendWindow(r);
  const { data, error } = await supabase.rpc("admin_dashboard", {
    p_from: r.from, p_to: r.to, p_prev_from: r.prevFrom, p_prev_to: r.prevTo, p_trend_from: t.from, p_trend_to: t.to,
  });
  if (error) {
    console.error("admin_dashboard", error.message);
    return null;
  }
  return data as AdminDashboard;
});

export const n = (v: Money | null | undefined) => Number(v ?? 0);
