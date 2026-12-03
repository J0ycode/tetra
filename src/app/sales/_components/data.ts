import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type OverviewCustomer = {
  id: string;
  shop_name: string;
  contact_name: string | null;
  phone: string | null;
  state_code: string;
  credit_limit: number;
  outstanding: number;
  last_order_at: string | null;
  last_payment_at: string | null;
};

export type OverviewPayment = {
  id: string;
  customer_id: string;
  shop_name: string;
  amount: number;
  mode: string;
  reference: string | null;
  received_at: string;
};

export type Overview = {
  today: string;
  kpis: {
    orders_today: number;
    sales_today: number;
    sales_mtd: number;
    sales_prev_mtd: number;
    collections_today: number;
    collections_mtd: number;
    outstanding: number;
  };
  customers: OverviewCustomer[];
  payments: OverviewPayment[];
  by_mode: { mode: string; today: number | null; mtd: number }[];
};

/** One RPC per request, shared by every Suspense section on the page. */
export const getOverview = cache(async (): Promise<Overview | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("salesman_overview");
  if (error || !data) {
    console.error("salesman_overview failed", error);
    return null;
  }
  return data as Overview;
});
