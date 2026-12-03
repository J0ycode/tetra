import "server-only";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { parseRange, type DateRange } from "@/lib/range";
import type { Money, PaymentRow } from "../data";
import { MODES } from "../ui";

export type PaymentStatusRow = PaymentRow & { status: string; receipt_no: number | null; cheque_date: string | null };

export type PaymentsResult = {
  total: Money;
  count: number;
  pending_count: number;
  pending_total: Money;
  by_mode: Record<string, Money>;
  rows: PaymentStatusRow[];
  salesmen: { id: string; name: string }[];
};

export type PaymentFilters = { range: DateRange; mode: (typeof MODES)[number] | null; salesman: string | null; q: string };

export function parsePaymentFilters(sp: Record<string, string | string[] | undefined>): PaymentFilters {
  const mode = MODES.find((m) => m === sp.mode) ?? null;
  const salesman = typeof sp.salesman === "string" && z.uuid().safeParse(sp.salesman).success ? sp.salesman : null;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "";
  return { range: parseRange(sp, "mtd"), mode, salesman, q };
}

export async function getPayments(f: PaymentFilters, limit: number) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_payments", {
    p_from: f.range.from, p_to: f.range.to, p_mode: f.mode, p_salesman: f.salesman, p_q: f.q || null, p_limit: limit,
  });
  if (error) {
    console.error("admin_payments", error.message);
    return null;
  }
  return data as PaymentsResult;
}

export async function getPendingPayments() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_pending_payments");
  if (error) {
    console.error("admin_pending_payments", error.message);
    return null;
  }
  return data as PaymentStatusRow[];
}
