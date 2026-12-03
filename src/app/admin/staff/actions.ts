"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const ROLES = ["admin", "salesman", "inventory"] as const;

export type StaffState = { ok: boolean; message: string } | null;

const createSchema = z.object({
  full_name: z.string().trim().min(1, "Name is required").max(120),
  login_id: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,31}$/, "Login ID: 3-32 letters, digits, dot, dash or underscore"),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
  role: z.enum(ROLES),
});

export async function createStaff(_: StaffState, form: FormData): Promise<StaffState> {
  await requireRole("admin");
  const parsed = createSchema.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join("; ") };

  const admin = createAdminClient();
  if (!admin) return { ok: false, message: "Staff creation is not configured: set SUPABASE_SECRET_KEY on the server." };

  const { full_name, login_id, password, role } = parsed.data;
  const { data, error } = await admin.auth.admin.createUser({
    email: `${login_id}@tetra.local`,
    password,
    email_confirm: true,
    user_metadata: { full_name },
  });
  if (error || !data.user) {
    return { ok: false, message: /already|registered|exists/i.test(error?.message ?? "") ? "That login ID is already taken." : "Could not create the user." };
  }

  // Role/active are set through the admin-checked RPC as the signed-in admin.
  const supabase = await createClient();
  const { error: rpcError } = await supabase.rpc("admin_update_profile", { p_id: data.user.id, p_role: role, p_active: true, p_full_name: full_name });
  if (rpcError) return { ok: false, message: "User created but setting the role failed. Edit the user below to retry." };

  revalidatePath("/admin/staff");
  return { ok: true, message: `Created ${login_id}.` };
}

const updateSchema = z.object({
  id: z.uuid(),
  role: z.enum(ROLES),
  active: z.enum(["true", "false"]).transform((v) => v === "true"),
});

export async function updateStaff(_: StaffState, form: FormData): Promise<StaffState> {
  const me = await requireRole("admin");
  // The toggle button submits "active"; a role change (no submitter) keeps the current value.
  const parsed = updateSchema.safeParse({ id: form.get("id"), role: form.get("role"), active: form.get("active") ?? form.get("current_active") });
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const { id, role, active } = parsed.data;
  if (id === me.id && (role !== "admin" || !active)) return { ok: false, message: "You cannot demote or deactivate your own account." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_profile", { p_id: id, p_role: role, p_active: active, p_full_name: null });
  if (error) return { ok: false, message: "Could not update the user." };

  revalidatePath("/admin/staff");
  return { ok: true, message: "Saved." };
}
