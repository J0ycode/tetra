import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { Badge } from "@/components/ui/Badge";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { cn } from "@/components/ui/cn";
import { ErrorState, PageHeader } from "@/components/ui/Page";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole, type Role } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { tdClass, thClass } from "../ui";
import { CreateStaffForm, StaffRowForm } from "./StaffForms";

type StaffRow = { id: string; full_name: string; role: Role; active: boolean; login: string | null };

async function listStaff(): Promise<{ rows: StaffRow[]; configured: boolean } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("id, full_name, role, active").order("full_name");
  if (error) return null;

  const admin = createAdminClient();
  const logins = new Map<string, string>();
  if (admin) {
    const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
    for (const u of users?.users ?? []) if (u.email) logins.set(u.id, u.email.replace(/@tetra\.local$/, ""));
  }
  return {
    configured: Boolean(admin),
    rows: (data ?? []).map((p) => ({ ...(p as Omit<StaffRow, "login">), login: logins.get(p.id) ?? null })),
  };
}

export default async function Page() {
  const profile = await requireRole("admin");
  return (
    <AppShell profile={profile} title="Staff">
      <PageHeader title="Staff" description="Sign-in accounts, roles and access." />
      <div className="space-y-4 md:space-y-6">
        <Suspense fallback={<CardSkeleton rows={6} />}>
          <Staff selfId={profile.id} />
        </Suspense>
      </div>
    </AppShell>
  );
}

async function Staff({ selfId }: { selfId: string }) {
  const data = await listStaff();
  if (!data) return <ErrorState>Could not load staff. Refresh to try again.</ErrorState>;
  return (
    <>
      <Card>
        <CardHeader title={`${data.rows.length} users`} />
        <div className="overflow-x-auto">
          <table className="w-full">
            <caption className="sr-only">Staff</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className={cn(thClass, "text-left")}>Name</th>
                <th scope="col" className={cn(thClass, "text-left")}>Login ID</th>
                <th scope="col" className={cn(thClass, "text-left")}>Status</th>
                <th scope="col" className={cn(thClass, "text-right")}>Role and access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td className={cn(tdClass, "font-medium")}>{r.full_name || "Unnamed"}{r.id === selfId && <span className="ml-1.5 text-[13px] font-normal text-fg-2">(you)</span>}</td>
                  <td className={cn(tdClass, "text-fg-2 tabular-nums")}>{r.login ?? "—"}</td>
                  <td className={tdClass}><Badge tone={r.active ? "success" : "neutral"}>{r.active ? "Active" : "Inactive"}</Badge></td>
                  <td className={tdClass}><StaffRowForm id={r.id} role={r.role} active={r.active} self={r.id === selfId} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card className="max-w-2xl">
        <CardHeader title="Add user" description="Creates a sign-in account. The user signs in with the login ID and password." />
        <CardBody>
          {data.configured ? (
            <CreateStaffForm />
          ) : (
            <p role="status" className="rounded-md bg-surface-muted px-3 py-2 text-[13px] text-fg-2">
              Creating users needs the Supabase secret key. Set <code className="font-mono">SUPABASE_SECRET_KEY</code> in the server environment and restart.
            </p>
          )}
        </CardBody>
      </Card>
    </>
  );
}
