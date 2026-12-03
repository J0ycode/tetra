"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const voidSchema = z.object({ id: z.uuid(), reason: z.string().trim().min(1, "A reason is required").max(200) });

export async function voidPayment(_: string | null, form: FormData): Promise<string | null> {
  await requireRole("admin");
  const parsed = voidSchema.safeParse({ id: form.get("id"), reason: form.get("reason") ?? "" });
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Invalid request.";

  const supabase = await createClient();
  const { error } = await supabase.rpc("void_payment", { p_payment: parsed.data.id, p_reason: parsed.data.reason });
  if (error) {
    if (/already voided/.test(error.message)) return "This payment is already voided.";
    if (/bounced/.test(error.message)) return "A bounced cheque cannot be voided.";
    return "Could not void the payment.";
  }

  revalidatePath("/admin/payments");
  revalidatePath("/admin");
  return null;
}

const idSchema = z.uuid();

export async function verifyPayment(_: string | null, form: FormData): Promise<string | null> {
  await requireRole("admin");
  const id = idSchema.safeParse(form.get("id"));
  if (!id.success) return "Invalid request.";

  const supabase = await createClient();
  const { error } = await supabase.rpc("verify_payment", { p_payment: id.data });
  if (error) return /not pending/.test(error.message) ? "This payment is no longer pending." : "Could not verify the payment.";

  revalidatePath("/admin/payments");
  revalidatePath("/admin");
  return null;
}

export async function markBounced(_: string | null, form: FormData): Promise<string | null> {
  await requireRole("admin");
  const parsed = voidSchema.safeParse({ id: form.get("id"), reason: form.get("reason") ?? "" });
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Invalid request.";

  const supabase = await createClient();
  const { error } = await supabase.rpc("cheque_bounced", { p_payment: parsed.data.id, p_reason: parsed.data.reason });
  if (error) return /already|only cheques/.test(error.message) ? "This payment cannot be marked bounced." : "Could not mark the cheque bounced.";

  revalidatePath("/admin/payments");
  revalidatePath("/admin");
  return null;
}
