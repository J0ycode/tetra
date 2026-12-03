import { Suspense } from "react";
import { PackageOpen } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Card } from "@/components/ui/Card";
import { EmptyState, PageHeader } from "@/components/ui/Page";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { getPackingQueue } from "../_lib/data";
import { PackingList } from "./PackingList";

async function Queue() {
  const orders = await getPackingQueue();
  if (orders.length === 0) {
    return (
      <Card className="p-4 md:p-5">
        <EmptyState icon={PackageOpen} title="Packing queue is clear" description="Confirmed orders will show up here." />
      </Card>
    );
  }
  return <PackingList orders={orders} />;
}

export default async function Page() {
  const profile = await requireRole("inventory", "admin");
  return (
    <AppShell profile={profile} title="Packing">
      <PageHeader title="Packing" description="Confirmed orders to pick and pack. Print the pick list, then mark each order packed." />
      <Suspense fallback={<CardSkeleton rows={8} />}>
        <Queue />
      </Suspense>
    </AppShell>
  );
}
