"use server";

import { revalidatePath } from "next/cache";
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

export type PlaceOrderState =
  | { ok: true; orderId: string }
  | { ok: false; error: string; existing?: { id: string; order_no: number | string } }
  | null;

const RPC_ERRORS: [string, string][] = [
  ["customer not found or inactive", "This customer is inactive or no longer exists. Please pick another customer."],
  ["product missing or inactive", "One or more products in the cart are no longer available. Please remove them and try again."],
  ["not your customer", "This customer is not assigned to you."],
  ["invalid item quantity", "One or more quantities are invalid. Please check the cart."],
  ["order has no items", "Cart is empty."],
  ["company not configured", "Company settings are not configured yet. Please contact the admin."],
  ["duplicate client id", "This cart was already used for another order. Please refresh the page and try again."],
  ["notes too long", "Notes are too long. Please keep them under 1000 characters."],
];

function friendlyError(message: string | undefined): string {
  const m = (message ?? "").toLowerCase();
  return RPC_ERRORS.find(([k]) => m.includes(k))?.[1] ?? "Could not place order. Please try again.";
}

export async function placeOrder(_: PlaceOrderState, form: FormData): Promise<PlaceOrderState> {
  await requireRole("salesman", "admin");
  const parsed = orderSchema.safeParse({ notes: "", ...Object.fromEntries(form.entries()) });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid order." };

  const { customer_id, client_id, notes, items } = parsed.data;
  const supabase = await createClient();

  // place_order() silently returns an earlier order for a reused client_id; surface that instead.
  const { data: existing } = await supabase
    .from("orders")
    .select("id, order_no")
    .eq("client_id", client_id)
    .maybeSingle();
  if (existing) {
    return { ok: false, error: "Order already placed", existing: { id: existing.id, order_no: existing.order_no } };
  }

  const { data, error } = await supabase.rpc("place_order", {
    p_customer_id: customer_id,
    p_items: items,
    p_notes: notes,
    p_client_id: client_id,
  });
  if (error || typeof data !== "string") {
    console.error("place_order failed", error);
    return { ok: false, error: friendlyError(error?.message) };
  }

  revalidatePath("/sales");
  revalidatePath("/sales/orders");
  return { ok: true, orderId: data };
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
