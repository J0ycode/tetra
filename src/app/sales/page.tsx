import { Suspense } from "react";
import { Plus } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { LinkButton } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/Page";
import { RefreshStamp } from "@/components/ui/RefreshStamp";
import { CardSkeleton, StatRowSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { istDateTime } from "@/lib/format";
import { CustomersSection, KpiSection, PaymentsSection, RecentOrdersSection } from "./_components/sections";

export default async function Page() {
  const profile = await requireRole("salesman", "admin");
  const now = istDateTime(new Date());

  return (
    <AppShell profile={profile} title="Home">
      <PageHeader
        title={`Welcome, ${profile.full_name || "salesman"}`}
        description={<RefreshStamp at={now} />}
        actions={
          <LinkButton href="/sales/order/new">
            <Plus className="size-4" aria-hidden="true" />
            New order
          </LinkButton>
        }
      />
      <div className="space-y-6">
        <Suspense fallback={<StatRowSkeleton count={6} />}>
          <KpiSection />
        </Suspense>
        <Suspense fallback={<CardSkeleton rows={6} />}>
          <CustomersSection />
        </Suspense>
        <div className="grid gap-6 lg:grid-cols-2">
          <Suspense fallback={<CardSkeleton rows={6} />}>
            <PaymentsSection />
          </Suspense>
          <Suspense fallback={<CardSkeleton rows={6} />}>
            <RecentOrdersSection profile={profile} />
          </Suspense>
        </div>
      </div>
    </AppShell>
  );
}
