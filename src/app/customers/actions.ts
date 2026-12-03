"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { STATES } from "@/lib/gst";
import { createClient } from "@/lib/supabase/server";

const optText = (max: number) =>
  z.string().trim().max(max).transform((v) => v || null);

const customerSchema = z
  .object({
    shop_name: z.string().trim().min(1).max(200),
    contact_name: optText(120),
    phone: z.string().trim().regex(/^$|^[0-9+\- ]{6,20}$/, "Invalid phone").transform((v) => v || null),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^$|^[0-9]{2}[A-Z0-9]{13}$/, "Invalid GSTIN")
      .transform((v) => v || null),
    state_code: z.string().refine((v) => v in STATES, "Select a state"),
    address: optText(500),
    salesman_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
    credit_limit: z.coerce.number().min(0).max(1e10),
    credit_days: z.coerce.number().int().min(0).max(365),
    active: z.literal("on").optional().transform((v) => v === "on"),
  })
  .refine((c) => !c.gstin || c.gstin.slice(0, 2) === c.state_code, {
    path: ["gstin"],
    message: "GSTIN state code must match the selected state",
  });

const issues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");

export async function saveCustomer(id: string | null, _: string | null, form: FormData): Promise<string | null> {
  const profile = await requireRole("admin", "salesman");
  const isAdmin = profile.role === "admin";
  if (id && !isAdmin) return "Only admin can edit customers.";

  const raw = Object.fromEntries(form.entries());
  const parsed = customerSchema.safeParse({
    contact_name: "", phone: "", gstin: "", address: "", salesman_id: "", credit_limit: 0, credit_days: 0,
    ...raw,
  });
  if (!parsed.success) return issues(parsed.error);

  const row = isAdmin
    ? parsed.data
    : { ...parsed.data, salesman_id: profile.id, credit_limit: 0, credit_days: 0, active: true };

  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from("customers").update(row).eq("id", id).select("id").single()
    : await supabase.from("customers").insert(row).select("id").single();
  if (error || !data) return "Could not save customer.";

  revalidatePath("/customers");
  redirect(`/customers/${data.id}`);
}

const paymentSchema = z.object({
  amount: z.coerce.number().positive().max(1e10),
  mode: z.enum(["cash", "upi", "bank", "cheque", "other"]),
  reference: optText(100),
});

export async function recordPayment(customerId: string, _: string | null, form: FormData): Promise<string | null> {
  // Salesmen record field collections via /sales/collections (pending admin verification).
  const profile = await requireRole("admin");
  const parsed = paymentSchema.safeParse({ reference: "", ...Object.fromEntries(form.entries()) });
  if (!parsed.success) return issues(parsed.error);
  if (!z.uuid().safeParse(customerId).success) return "Invalid customer.";

  const supabase = await createClient();
  const { error } = await supabase
    .from("payments")
    .insert({ ...parsed.data, customer_id: customerId, received_by: profile.id });
  if (error) return "Could not record payment.";

  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
  revalidatePath("/admin/payments");
  return parsed.data.mode === "cheque" ? "Cheque recorded. It will be credited once cleared." : "Payment recorded.";
}

const ledgerSchema = z.object({
  type: z.enum(["opening", "adjust"]),
  side: z.enum(["debit", "credit"]),
  amount: z.coerce.number().positive().max(1e10),
  note: optText(200),
});

export async function addLedgerEntry(customerId: string, _: string | null, form: FormData): Promise<string | null> {
  await requireRole("admin");
  const parsed = ledgerSchema.safeParse({ note: "", ...Object.fromEntries(form.entries()) });
  if (!parsed.success) return issues(parsed.error);
  if (!z.uuid().safeParse(customerId).success) return "Invalid customer.";

  const { type, side, amount, note } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("customer_ledger").insert({
    customer_id: customerId,
    type,
    note,
    debit: side === "debit" ? amount : 0,
    credit: side === "credit" ? amount : 0,
  });
  if (error) return "Could not add entry.";

  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
  return "Entry added.";
}
