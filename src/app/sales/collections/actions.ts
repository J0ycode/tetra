"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type CollectionState = { ok: boolean; msg: string; receipt?: number } | null;

const schema = z
  .object({
    customer_id: z.uuid("Select a customer"),
    client_id: z.uuid(),
    amount: z.coerce.number().positive("Enter an amount").max(1e10).multipleOf(0.01, "Max 2 decimals"),
    mode: z.enum(["cash", "upi", "cheque", "bank"]),
    reference: z.string().trim().max(100).transform((v) => v || null),
    cheque_date: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null),
  })
  .refine((v) => v.mode === "cash" || v.reference, { path: ["reference"], message: "Reference is required for this mode" })
  .refine((v) => v.mode !== "cheque" || v.cheque_date, { path: ["cheque_date"], message: "Cheque date is required" });

export async function recordCollection(_: CollectionState, form: FormData): Promise<CollectionState> {
  await requireRole("salesman");
  const parsed = schema.safeParse({ reference: "", cheque_date: "", ...Object.fromEntries(form.entries()) });
  if (!parsed.success) return { ok: false, msg: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_collection", {
    p_customer: d.customer_id, p_amount: d.amount, p_mode: d.mode, p_ref: d.reference,
    p_cheque_date: d.mode === "cheque" ? d.cheque_date : null, p_client_id: d.client_id,
  });
  if (error) {
    if (/customer not found/.test(error.message)) return { ok: false, msg: "This customer is not assigned to you." };
    console.error("record_collection", error.message);
    return { ok: false, msg: "Could not record the collection." };
  }
  const r = data as { receipt_no: number; duplicate: boolean };

  revalidatePath("/sales/collections");
  revalidatePath(`/customers/${d.customer_id}`);
  return { ok: true, receipt: r.receipt_no, msg: r.duplicate ? "Already recorded." : "Collection recorded. Pending admin verification." };
}
