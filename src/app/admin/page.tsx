import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { PageHeader } from "@/components/ui/Page";
import { RangePicker } from "@/components/ui/RangePicker";
import { RefreshStamp } from "@/components/ui/RefreshStamp";
import { CardSkeleton, StatRowSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { istTime } from "@/lib/format";
import { parseRange } from "@/lib/range";
import { Attention, KpiRow, Pipeline, Receivables, RecentPayments, Salesmen, TopLists, Trend } from "./sections";

export default async function Page({ searchParams }: PageProps<"/admin">) {
  const profile = await requireRole("admin");
  const sp = await searchParams;
  const range = parseRange(sp);
  const sort = typeof sp.sort === "string" ? sp.sort : undefined;
  const dir = typeof sp.dir === "string" ? sp.dir : undefined;
  const key = `${range.from}:${range.to}`;

  return (
    <AppShell profile={profile} title="Dashboard">
      <PageHeader
        title="Dashboard"
        description={`${range.label} · amounts incl. GST, excl. cancelled orders`}
        actions={<RefreshStamp at={istTime()} />}
      />
      <div className="space-y-4 md:space-y-6">
        <RangePicker preset={range.preset} from={range.from} to={range.to} />

        <Suspense key={`k${key}`} fallback={<StatRowSkeleton count={6} />}>
          <KpiRow range={range} />
        </Suspense>

        <Suspense fallback={<CardSkeleton rows={2} />}>
          <Pipeline range={range} />
        </Suspense>

        <div className="grid gap-4 md:gap-6 lg:grid-cols-3">
          <Suspense key={`t${key}`} fallback={<CardSkeleton rows={6} className="lg:col-span-2" />}>
            <Trend range={range} />
          </Suspense>
          <Suspense fallback={<CardSkeleton rows={6} />}>
            <Attention range={range} />
          </Suspense>
        </div>

        <Suspense key={`s${key}`} fallback={<CardSkeleton rows={4} />}>
          <Salesmen range={range} sort={sort} dir={dir} />
        </Suspense>

        <div className="grid gap-4 md:gap-6 lg:grid-cols-3">
          <Suspense key={`p${key}`} fallback={<><CardSkeleton rows={5} /><CardSkeleton rows={5} /><CardSkeleton rows={5} /></>}>
            <TopLists range={range} />
          </Suspense>
        </div>

        <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
          <Suspense fallback={<CardSkeleton rows={5} />}>
            <Receivables range={range} />
          </Suspense>
          <Suspense fallback={<CardSkeleton rows={5} />}>
            <RecentPayments range={range} />
          </Suspense>
        </div>
      </div>
    </AppShell>
  );
}
