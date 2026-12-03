import { Suspense } from "react";
import { Undo2 } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { EmptyState, PageHeader } from "@/components/ui/Page";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ReturnsList, type PendingReturn } from "./ReturnsList";

async function List() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pending_returns");
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as PendingReturn[];
  if (rows.length === 0) return <EmptyState icon={Undo2} title="No returns waiting" description="Goods brought back from deliveries appear here for check-in." />;
  return <ReturnsList rows={rows} />;
}

export default async function Page() {
  const profile = await requireRole("inventory", "admin");
  return (
    <AppShell profile={profile} title="Returns">
      <PageHeader title="Returns" description="Check in goods brought back from deliveries. Good units go back to stock; damaged units are written off." />
      <Suspense fallback={<CardSkeleton rows={6} />}>
        <List />
      </Suspense>
    </AppShell>
  );
}
