import "server-only";
import { createClient } from "@/lib/supabase/server";

type Money = number | string;
const n = (v: Money | null | undefined) => Number(v ?? 0);

export type CreditNoteRow = {
  id: string;
  credit_note_no: string;
  note_date: string;
  order_id: string;
  order_no: number | null;
  invoice_no: string | null;
  buyer_name: string;
  reason: string;
  total: number;
  status: string;
};

type RawRow = {
  id: string;
  credit_note_no: string;
  note_date: string;
  order_id: string;
  buyer_name: string | null;
  reason: string;
  total: Money;
  status: string;
  orders: { order_no: number } | { order_no: number }[] | null;
  invoices: { invoice_no: string } | { invoice_no: string }[] | null;
  customers: { shop_name: string } | { shop_name: string }[] | null;
};

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export async function getCreditNotes(orderId?: string): Promise<CreditNoteRow[]> {
  const supabase = await createClient();
  let q = supabase
    .from("credit_notes")
    .select("id, credit_note_no, note_date, order_id, buyer_name, reason, total, status, orders(order_no), invoices(invoice_no), customers(shop_name)")
    .order("created_at", { ascending: false })
    .limit(500);
  if (orderId) q = q.eq("order_id", orderId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as RawRow[]).map((r) => ({
    id: r.id,
    credit_note_no: r.credit_note_no,
    note_date: r.note_date,
    order_id: r.order_id,
    order_no: one(r.orders)?.order_no ?? null,
    invoice_no: one(r.invoices)?.invoice_no ?? null,
    buyer_name: r.buyer_name ?? one(r.customers)?.shop_name ?? "",
    reason: r.reason,
    total: n(r.total),
    status: r.status,
  }));
}

export type CreditNoteItem = {
  id: number;
  name: string;
  sku: string;
  unit: string | null;
  hsn: string | null;
  qty: number;
  rate: number;
  gst_rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
};

export type CreditNoteDetail = {
  id: string;
  credit_note_no: string;
  note_date: string;
  order_id: string;
  order_no: number | null;
  invoice_no: string | null;
  invoice_date: string | null;
  reason: string;
  is_interstate: boolean;
  taxable_total: number;
  cgst_total: number;
  sgst_total: number;
  igst_total: number;
  round_off: number;
  total: number;
  status: string;
  supplier: { name: string | null; gstin: string | null; state_code: string | null; address: string | null; phone: string | null };
  buyer: { name: string | null; gstin: string | null; state_code: string | null; address: string | null; contact: string | null; phone: string | null };
  items: CreditNoteItem[];
};

export async function getCreditNote(id: string): Promise<CreditNoteDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("credit_notes")
    .select("*, orders(order_no), invoices(invoice_no, created_at), credit_note_items(*)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const d = data as Record<string, unknown> & {
    orders: { order_no: number } | null;
    invoices: { invoice_no: string; created_at: string } | null;
    credit_note_items: (Omit<CreditNoteItem, "rate" | "gst_rate" | "taxable" | "cgst" | "sgst" | "igst"> & Record<"rate" | "gst_rate" | "taxable" | "cgst" | "sgst" | "igst", Money>)[];
  };
  const s = (k: string) => (d[k] as string | null) ?? null;
  return {
    id: s("id")!,
    credit_note_no: s("credit_note_no")!,
    note_date: s("note_date")!,
    order_id: s("order_id")!,
    order_no: d.orders?.order_no ?? null,
    invoice_no: d.invoices?.invoice_no ?? null,
    invoice_date: d.invoices?.created_at ?? null,
    reason: s("reason") ?? "",
    is_interstate: Boolean(d.is_interstate),
    taxable_total: n(d.taxable_total as Money),
    cgst_total: n(d.cgst_total as Money),
    sgst_total: n(d.sgst_total as Money),
    igst_total: n(d.igst_total as Money),
    round_off: n(d.round_off as Money),
    total: n(d.total as Money),
    status: s("status") ?? "issued",
    supplier: { name: s("supplier_name"), gstin: s("supplier_gstin"), state_code: s("supplier_state_code"), address: s("supplier_address"), phone: s("supplier_phone") },
    buyer: { name: s("buyer_name"), gstin: s("buyer_gstin"), state_code: s("buyer_state_code"), address: s("buyer_address"), contact: s("buyer_contact"), phone: s("buyer_phone") },
    items: [...d.credit_note_items]
      .sort((a, b) => a.id - b.id)
      .map((i) => ({ ...i, rate: n(i.rate), gst_rate: n(i.gst_rate), taxable: n(i.taxable), cgst: n(i.cgst), sgst: n(i.sgst), igst: n(i.igst) })),
  };
}
