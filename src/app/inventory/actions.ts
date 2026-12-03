"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ADJUST_REASONS } from "./_lib/reasons";

export type StockActionResult = { error: string | null; message?: string };

type RpcError = { code?: string; message: string };

/** Our RPCs raise plain exceptions (SQLSTATE P0001) with user-safe text; anything else stays generic. */
function fail(fn: string, error: RpcError): StockActionResult {
  console.error(`${fn} failed`, error);
  if (error.code === "P0001" || error.code === "42501") return { error: error.message };
  return { error: "Something went wrong. Please try again." };
}

const inwardSchema = z.object({
  lines: z
    .array(z.object({ product_id: z.uuid("Choose a product."), qty: z.number().int().min(1, "Quantity must be at least 1.").max(1000000) }))
    .min(1, "Add at least one line.")
    .max(200, "Too many lines."),
  supplier: z.string().trim().max(120, "Supplier name is too long."),
  ref: z.string().trim().max(60, "Reference is too long."),
});

export async function receiveStock(lines: { product_id: string; qty: number }[], supplier: string, ref: string): Promise<StockActionResult> {
  await requireRole("admin", "inventory");
  const p = inwardSchema.safeParse({ lines, supplier, ref });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid input." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("receive_stock", { p_lines: p.data.lines, p_supplier: p.data.supplier, p_ref: p.data.ref });
  if (error) return fail("receive_stock", error);
  revalidatePath("/inventory", "layout");
  return { error: null, message: `Stock received for ${Number(data)} product(s).` };
}

const adjustSchema = z.object({
  product: z.uuid("Choose a product."),
  delta: z
    .number()
    .int("Quantity must be a whole number.")
    .min(-1000000)
    .max(1000000)
    .refine((v) => v !== 0, "Quantity must not be zero."),
  reason: z.enum(ADJUST_REASONS, "Choose a reason."),
});

export async function adjustStock(product: string, delta: number, reason: string): Promise<StockActionResult> {
  await requireRole("admin", "inventory");
  const p = adjustSchema.safeParse({ product, delta, reason });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid input." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("adjust_stock", { p_product: p.data.product, p_delta: p.data.delta, p_reason: p.data.reason });
  if (error) return fail("adjust_stock", error);
  revalidatePath("/inventory", "layout");
  return { error: null, message: `Adjusted. On hand is now ${Number(data)}.` };
}
