import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { PageHeader } from "@/components/ui/Page";
import { RefreshStamp } from "@/components/ui/RefreshStamp";
import { CardSkeleton, StatRowSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { istTime } from "@/lib/format";
import { parseFilters } from "./_lib/data";
import { CategorySection, DemandSection, KpiTiles, MovementsSection, PackingSection, ReorderSection, StockSection } from "./_components/sections";

type SP = Promise<Record<string, string | string[] | undefined>>;

async function FilteredStock({ searchParams }: { searchParams: SP }) {
  return <StockSection filters={parseFilters(await searchParams)} />;
}

export default async function Page({ searchParams }: { searchParams: SP }) {
  const profile = await requireRole("inventory", "admin");
  return (
    <AppShell profile={profile} title="Stock">
      <PageHeader title="Store overview" description="Stock levels, open demand and the packing queue." actions={<RefreshStamp at={istTime()} />} />
      <div className="space-y-6">
        <Suspense fallback={<StatRowSkeleton count={8} />}>
          <KpiTiles />
        </Suspense>
        <div className="grid gap-6 lg:grid-cols-2">
          <Suspense fallback={<CardSkeleton rows={6} />}>
            <DemandSection />
          </Suspense>
          <Suspense fallback={<CardSkeleton rows={6} />}>
            <PackingSection />
          </Suspense>
        </div>
        <Suspense fallback={<CardSkeleton rows={10} />}>
          <FilteredStock searchParams={searchParams} />
        </Suspense>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Suspense fallback={<CardSkeleton rows={8} />}>
              <MovementsSection />
            </Suspense>
          </div>
          <div className="space-y-6">
            <Suspense fallback={<CardSkeleton rows={5} />}>
              <ReorderSection />
            </Suspense>
            <Suspense fallback={<CardSkeleton rows={4} />}>
              <CategorySection />
            </Suspense>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
