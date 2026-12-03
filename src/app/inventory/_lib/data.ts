import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { sanitizeSearch } from "@/lib/util";

export type StockStatus = "ok" | "low" | "out";

export type Overview = {
  generated_at: string;
  kpis: {
    total_skus: number;
    active_skus: number;
    out_of_stock: number;
    low_stock: number;
    on_hand: number;
    reserved: number;
    available: number;
    stock_value: number;
  };
  demand: { id: string; sku: string; name: string; unit: string; demand: number; orders: number; on_hand: number; shortfall: number }[];
  packing: { id: string; order_no: number; status: string; shop_name: string; created_at: string; lines: number; units: number }[];
  reorder: { id: string; sku: string; name: string; available: number; reorder_level: number; shortfall: number }[];
  categories: { category: string; skus: number; units: number; value: number }[];
  movements: {
    id: number;
    type: string;
    qty: number;
    ref_type: string | null;
    reason: string | null;
    created_at: string;
    product_id: string;
    sku: string;
    name: string;
    user_name: string | null;
  }[];
};

export type StockRow = {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  active: boolean;
  on_hand: number;
  reserved: number;
  available: number;
  reorder_level: number;
  status: StockStatus;
};

export type StockFilters = { category: string | null; status: StockStatus | null; q: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseFilters(sp: Record<string, string | string[] | undefined>): StockFilters {
  const pick = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  };
  const category = pick("category");
  const status = pick("status");
  return {
    category: UUID.test(category) ? category : null,
    status: status === "ok" || status === "low" || status === "out" ? status : null,
    q: sanitizeSearch(pick("q").slice(0, 80)),
  };
}

/** Deduped per request so every Suspense section shares one RPC call. */
export const getOverview = cache(async (): Promise<Overview> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("inventory_overview");
  if (error) throw new Error("Could not load inventory overview");
  return data as Overview;
});

export async function getStock(f: StockFilters): Promise<StockRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("inventory_stock_list", {
    p_category: f.category,
    p_status: f.status,
    p_q: f.q || null,
  });
  if (error) throw new Error("Could not load stock");
  return (data ?? []) as StockRow[];
}

export const getCategories = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.from("categories").select("id, name").order("sort").order("name");
  return (data ?? []) as { id: string; name: string }[];
});

/** Pick list for the store: item names and quantities only, never rates or totals. */
export type PackingOrder = {
  id: string;
  order_no: number;
  status: "confirmed" | "packing";
  shop_name: string;
  created_at: string;
  items: { item_id: string; sku: string; name: string; unit: string; qty: number }[];
};

export async function getPackingQueue(): Promise<PackingOrder[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("packing_queue");
  if (error) throw new Error("Could not load packing queue");
  return (data ?? []) as PackingOrder[];
}

export async function getProductOptions(): Promise<{ id: string; sku: string; name: string; unit: string }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("products").select("id, sku, name, unit").order("name").limit(2000);
  if (error) throw new Error("Could not load products");
  return data ?? [];
}
