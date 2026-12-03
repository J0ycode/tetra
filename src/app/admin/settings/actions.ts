"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { STATES } from "@/lib/gst";
import { createClient } from "@/lib/supabase/server";

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const companySchema = z
  .object({
    name: z.string().trim().min(1, "Company name is required").max(200),
    gstin: z.string().trim().toUpperCase().refine((v) => v === "" || GSTIN.test(v), "Invalid GSTIN (15 characters)"),
    state_code: z.string().refine((v) => v in STATES, "Select a state"),
    address: z.string().trim().max(500),
  })
  .refine((c) => !c.gstin || c.gstin.slice(0, 2) === c.state_code, {
    path: ["gstin"],
    message: "GSTIN must start with the selected state code",
  });

export type SettingsState = { ok: boolean; message: string } | null;

export async function saveCompany(_: SettingsState, form: FormData): Promise<SettingsState> {
  await requireRole("admin");
  const parsed = companySchema.safeParse({
    name: form.get("name") ?? "",
    gstin: form.get("gstin") ?? "",
    state_code: form.get("state_code") ?? "",
    address: form.get("address") ?? "",
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join("; ") };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_company", {
    p_name: parsed.data.name,
    p_gstin: parsed.data.gstin || null,
    p_state_code: parsed.data.state_code,
    p_address: parsed.data.address || null,
  });
  if (error) return { ok: false, message: error.message || "Could not save company details." };

  revalidatePath("/admin/settings");
  return { ok: true, message: "Company details saved." };
}
