"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type ReturnActionResult = { error: string | null; message?: string };

const schema = z.object({
  id: z.uuid("Invalid return."),
  good: z.number().int().min(0, "Quantity cannot be negative.").max(1000000),
  damaged: z.number().int().min(0, "Quantity cannot be negative.").max(1000000),
});

export async function receiveReturn(id: string, good: number, damaged: number): Promise<ReturnActionResult> {
  await requireRole("inventory", "admin");
  const p = schema.safeParse({ id, good, damaged });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid input." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("receive_return", { p_return: p.data.id, p_good: p.data.good, p_damaged: p.data.damaged });
  if (error) {
    console.error("receive_return failed", error);
    if (error.code === "P0001" || error.code === "42501") return { error: error.message };
    return { error: "Something went wrong. Please try again." };
  }
  revalidatePath("/inventory/returns");
  revalidatePath("/inventory");
  return { error: null, message: typeof data === "string" && data ? `Checked in. Credit note ${data} issued.` : "Checked in." };
}
