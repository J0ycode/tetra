"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const itemsSchema = z
  .array(z.object({ product_id: z.uuid(), qty: z.number().int().positive().max(100000) }))
  .min(1, "Cart is empty")
  .max(500);

const orderSchema = z.object({
  customer_id: z.uuid(),
  client_id: z.uuid(),
  notes: z.string().trim().max(1000),
  items: z.string().transform((s, ctx) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid cart" });
      return z.NEVER;
    }
  }).pipe(itemsSchema),
});

export async function placeOrder(_: string | null, form: FormData): Promise<string | null> {
  await requireRole("salesman", "admin");
  const parsed = orderSchema.safeParse({ notes: "", ...Object.fromEntries(form.entries()) });
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Invalid order.";

  const { customer_id, client_id, notes, items } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("place_order", {
    p_customer_id: customer_id,
    p_items: items,
    p_notes: notes,
    p_client_id: client_id,
  });
  if (error || typeof data !== "string") {
    console.error("place_order failed", error);
    return "Could not place order. Please try again.";
  }

  revalidatePath("/sales");
  revalidatePath("/sales/orders");
  redirect(`/sales/orders/${data}?placed=1`);
}

export async function cancelOrder(orderId: string): Promise<string | null> {
  await requireRole("salesman", "admin");
  if (!z.uuid().safeParse(orderId).success) return "Invalid order.";

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_order", { p_order_id: orderId });
  if (error) {
    console.error("cancel_order failed", error);
    return "Could not cancel order.";
  }

  revalidatePath(`/sales/orders/${orderId}`);
  revalidatePath("/sales/orders");
  revalidatePath("/sales");
  return null;
}
