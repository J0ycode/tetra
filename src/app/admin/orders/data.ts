import "server-only";
import { createClient } from "@/lib/supabase/server";
import { istStartOf, addDays } from "@/lib/format";
import { one, sanitizeSearch } from "@/lib/util";
import type { OrderStatus } from "./_shared";

export type BoardRow = {
  id: string;
  order_no: number;
  status: OrderStatus;
  created_at: string;
  grand_total: number;
  items: number;
  shop: string;
  salesman: string;
};

export async function getCounts(): Promise<Record<string, number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("order_status_counts");
  if (error) throw new Error("order_status_counts failed");
  return (data ?? {}) as Record<string, number>;
}

export async function listOrders(opts: { statuses: OrderStatus[]; q?: string; from?: string; to?: string }): Promise<{ rows: BoardRow[]; fetchedAt: number }> {
  const supabase = await createClient();
  let query = supabase
    .from("orders")
    .select("id, order_no, status, created_at, grand_total, customers!inner(shop_name), salesman:profiles!orders_salesman_id_fkey(full_name), order_items(count)")
    .in("status", opts.statuses)
    .order("created_at", { ascending: true })
    .limit(300);
  if (opts.from && opts.to) query = query.gte("created_at", istStartOf(opts.from)).lt("created_at", istStartOf(addDays(opts.to, 1)));
  const q = sanitizeSearch(opts.q ?? "").replace(/^#/, "");
  if (q) query = /^\d+$/.test(q) ? query.eq("order_no", Number(q)) : query.ilike("customers.shop_name", `%${q}%`);

  const { data, error } = await query;
  if (error) throw new Error("orders list failed");
  const rows = (data ?? []).map((o) => ({
    id: o.id,
    order_no: o.order_no,
    status: o.status as OrderStatus,
    created_at: o.created_at,
    grand_total: Number(o.grand_total),
    items: one(o.order_items as { count: number }[] | null)?.count ?? 0,
    shop: one(o.customers as { shop_name: string } | { shop_name: string }[] | null)?.shop_name ?? "-",
    salesman: one(o.salesman as { full_name: string } | { full_name: string }[] | null)?.full_name ?? "-",
  }));
  return { rows, fetchedAt: Date.now() };
}

export type OrderItem = {
  id: string;
  product_id: string;
  qty: number;
  picked_qty: number | null;
  returned_qty: number;
  rate: number;
  gst_rate: number;
  hsn: string;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  sku: string;
  name: string;
  unit: string;
};

export type Customer = {
  id: string;
  shop_name: string;
  contact_name: string | null;
  phone: string | null;
  gstin: string | null;
  state_code: string;
  address: string | null;
  credit_days: number;
};

export type OrderDetail = {
  id: string;
  order_no: number;
  status: OrderStatus;
  is_interstate: boolean;
  taxable_total: number;
  cgst_total: number;
  sgst_total: number;
  igst_total: number;
  round_off: number;
  grand_total: number;
  notes: string | null;
  box_count: number | null;
  vehicle_no: string | null;
  driver_name: string | null;
  delivery_note: string | null;
  created_at: string;
  salesman: string;
  customer: Customer;
  items: OrderItem[];
  invoice: Invoice | null;
};

/** Supplier/buyer fields are a snapshot taken when the invoice was issued; null only on rows the backfill could not fill. */
export type Invoice = {
  id: string;
  invoice_no: string;
  eway_bill_no: string | null;
  vehicle_no: string | null;
  created_at: string;
  supplier_name: string | null;
  supplier_gstin: string | null;
  supplier_state_code: string | null;
  supplier_address: string | null;
  supplier_phone: string | null;
  buyer_name: string | null;
  buyer_gstin: string | null;
  buyer_state_code: string | null;
  buyer_address: string | null;
  buyer_contact: string | null;
  buyer_phone: string | null;
};

type ProductEmbed = { sku: string; name: string; unit: string };
const DETAIL_SELECT =
  "id, order_no, status, is_interstate, taxable_total, cgst_total, sgst_total, igst_total, round_off, grand_total, notes, box_count, vehicle_no, driver_name, delivery_note, created_at, " +
  "customers(id, shop_name, contact_name, phone, gstin, state_code, address, credit_days), salesman:profiles!orders_salesman_id_fkey(full_name), " +
  "order_items(id, product_id, qty, picked_qty, returned_qty, rate, gst_rate, hsn, taxable, cgst, sgst, igst, products(sku, name, unit)), " +
  "invoices(id, invoice_no, eway_bill_no, vehicle_no, created_at, supplier_name, supplier_gstin, supplier_state_code, supplier_address, supplier_phone, " +
  "buyer_name, buyer_gstin, buyer_state_code, buyer_address, buyer_contact, buyer_phone)";

type RawOrder = Record<string, unknown> & {
  customers: Customer | Customer[] | null;
  salesman: { full_name: string } | { full_name: string }[] | null;
  order_items: (Record<string, unknown> & { products: ProductEmbed | ProductEmbed[] | null })[] | null;
  invoices: OrderDetail["invoice"] | NonNullable<OrderDetail["invoice"]>[];
};

function toDetail(o: RawOrder): OrderDetail {
  const n = (v: unknown) => Number(v ?? 0);
  const items = (o.order_items ?? [])
    .map((i) => {
      const p = one(i.products);
      return {
        id: String(i.id),
        product_id: String(i.product_id),
        qty: n(i.qty),
        picked_qty: i.picked_qty == null ? null : n(i.picked_qty),
        returned_qty: n(i.returned_qty),
        rate: n(i.rate),
        gst_rate: n(i.gst_rate),
        hsn: String(i.hsn),
        taxable: n(i.taxable),
        cgst: n(i.cgst),
        sgst: n(i.sgst),
        igst: n(i.igst),
        sku: p?.sku ?? "-",
        name: p?.name ?? "-",
        unit: p?.unit ?? "",
      };
    })
    .sort((a, b) => a.sku.localeCompare(b.sku));
  const customer = one(o.customers);
  if (!customer) throw new Error("order without customer");
  return {
    id: String(o.id),
    order_no: n(o.order_no),
    status: o.status as OrderStatus,
    is_interstate: Boolean(o.is_interstate),
    taxable_total: n(o.taxable_total),
    cgst_total: n(o.cgst_total),
    sgst_total: n(o.sgst_total),
    igst_total: n(o.igst_total),
    round_off: n(o.round_off),
    grand_total: n(o.grand_total),
    notes: (o.notes as string | null) ?? null,
    box_count: o.box_count == null ? null : n(o.box_count),
    vehicle_no: (o.vehicle_no as string | null) ?? null,
    driver_name: (o.driver_name as string | null) ?? null,
    delivery_note: (o.delivery_note as string | null) ?? null,
    created_at: String(o.created_at),
    salesman: one(o.salesman)?.full_name ?? "-",
    customer,
    items,
    invoice: one(o.invoices),
  };
}

export async function getOrder(id: string): Promise<OrderDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("orders").select(DETAIL_SELECT).eq("id", id).maybeSingle();
  if (error) throw new Error("order load failed");
  return data ? toDetail(data as unknown as RawOrder) : null;
}

/** Orders for print sheets, in the order the ids were given. */
export async function getOrders(ids: string[]): Promise<OrderDetail[]> {
  if (ids.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("orders").select(DETAIL_SELECT).in("id", ids);
  if (error) throw new Error("orders load failed");
  const list = (data ?? []).map((o) => toDetail(o as unknown as RawOrder));
  return ids.map((i) => list.find((o) => o.id === i)).filter((o): o is OrderDetail => Boolean(o));
}

export type OrderEvent = { id: number; from_status: string | null; to_status: string; note: string | null; created_at: string; by: string };

export async function getEvents(orderId: string): Promise<OrderEvent[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("order_events")
    .select("id, from_status, to_status, note, created_at, profiles(full_name)")
    .eq("order_id", orderId)
    .order("id");
  if (error) throw new Error("events load failed");
  return (data ?? []).map((e) => ({
    id: e.id,
    from_status: e.from_status,
    to_status: e.to_status,
    note: e.note,
    created_at: e.created_at,
    by: one(e.profiles as { full_name: string } | { full_name: string }[] | null)?.full_name ?? "",
  }));
}

export async function getBalance(customerId: string): Promise<{ credit_limit: number; outstanding: number; available_credit: number } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("customer_balances")
    .select("credit_limit, outstanding, available_credit")
    .eq("customer_id", customerId)
    .maybeSingle();
  if (error || !data) return null;
  return { credit_limit: Number(data.credit_limit), outstanding: Number(data.outstanding), available_credit: Number(data.available_credit) };
}

export type Company = { name: string; gstin: string | null; state_code: string; address: string | null; phone: string | null };

export async function getCompany(): Promise<Company | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("company").select("name, gstin, state_code, address, phone").eq("id", 1).maybeSingle();
  return data;
}

/** Parses ?ids=a,b,c into at most 200 valid uuids. */
export function parseIds(raw: string | string[] | undefined): string[] {
  const s = Array.isArray(raw) ? raw.join(",") : raw ?? "";
  const re = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return [...new Set(s.split(",").map((x) => x.trim()).filter((x) => re.test(x)))].slice(0, 200);
}
