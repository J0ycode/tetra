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
  if (error) return /already voided/.test(error.message) ? "This payment is already voided." : "Could not void the payment.";

  revalidatePath("/admin/payments");
  revalidatePath("/admin");
  return null;
}
