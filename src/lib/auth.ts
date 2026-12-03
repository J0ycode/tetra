import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "admin" | "salesman" | "inventory";
export type Profile = { id: string; full_name: string; role: Role; active: boolean };

export const homeFor: Record<Role, string> = {
  admin: "/admin",
  salesman: "/sales",
  inventory: "/inventory",
};

export async function getProfile(): Promise<Profile | null> {
  await connection();
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims.sub;
  if (!uid) return null;
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, role, active")
    .eq("id", uid)
    .single();
  return data as Profile | null;
}

export async function requireRole(...roles: Role[]): Promise<Profile> {
  const profile = await getProfile();
  if (!profile || !profile.active) redirect("/login");
  if (!roles.includes(profile.role)) redirect(homeFor[profile.role]);
  return profile;
}
