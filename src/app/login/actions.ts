"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Login ID: a bare ID maps to <id>@tetra.local; a full email is used as-is.
const schema = z.object({
  id: z.string().trim().toLowerCase().min(1).max(100),
  password: z.string().min(1).max(200),
});

export async function login(_: string | null, form: FormData): Promise<string | null> {
  const parsed = schema.safeParse({ id: form.get("id"), password: form.get("password") });
  if (!parsed.success) return "Enter your ID and password.";
  const { id, password } = parsed.data;
  const email = id.includes("@") ? id : `${id}@tetra.local`;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return "Invalid ID or password.";
  redirect("/");
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
