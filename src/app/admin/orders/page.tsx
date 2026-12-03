import { Suspense } from "react";
import Link from "next/link";
import { Inbox } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Card } from "@/components/ui/Card";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/Page";
import { RangePicker } from "@/components/ui/RangePicker";
import { RefreshStamp } from "@/components/ui/RefreshStamp";
import { Input } from "@/components/ui/Field";
import { buttonClass } from "@/components/ui/Button";
import { CardSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/components/ui/cn";
import { requireRole } from "@/lib/auth";
import { istTime } from "@/lib/format";
import { parseRange, rangeQuery, type DateRange } from "@/lib/range";
import { TABS, tabFor } from "./_shared";
import { getCounts, listOrders, type BoardRow } from "./data";
import { Board } from "./Board";
import { LiveOrders } from "./LiveOrders";

type Filters = { tab: (typeof TABS)[number]; q: string; range: DateRange | null };

export default async function Page({ searchParams }: PageProps<"/admin/orders">) {
  const profile = await requireRole("admin");
  const sp = await searchParams;
  const tab = tabFor(typeof sp.tab === "string" ? sp.tab : undefined);
  const q = typeof sp.q === "string" ? sp.q.slice(0, 60) : "";
  const range = typeof sp.range === "string" ? parseRange(sp) : null;
  const filters: Filters = { tab, q, range };
  const key = `${tab.key}:${q}:${range ? rangeQuery(range) : ""}`;

  return (
    <AppShell profile={profile} title="Orders">
      <PageHeader
        title="Orders"
        description="Review, pack, invoice and deliver incoming orders."
        actions={<RefreshStamp at={istTime()} />}
      />
      <LiveOrders />
      <div className="space-y-4">
        <Suspense fallback={<Skeleton className="h-9 w-full" />}>
          <Tabs filters={filters} />
        </Suspense>
        <div className="flex flex-wrap items-center gap-2">
          <form role="search" className="flex items-center gap-2" action="/admin/orders">
            <input type="hidden" name="tab" value={tab.key} />
            {range && <input type="hidden" name="range" value={range.preset} />}
            {range?.preset === "custom" && (
              <>
                <input type="hidden" name="from" value={range.from} />
                <input type="hidden" name="to" value={range.to} />
              </>
            )}
            <label htmlFor="order-q" className="sr-only">Search order number or shop</label>
            <Input id="order-q" name="q" type="search" defaultValue={q} placeholder="Order # or shop" className="w-56" />
            <button type="submit" className={buttonClass("secondary", "md")}>Search</button>
          </form>
          <Suspense fallback={<Skeleton className="h-8 w-72" />}>
            <RangePicker preset={range?.preset ?? "mtd"} from={range?.from ?? ""} to={range?.to ?? ""} />
          </Suspense>
          {(range || q) && (
            <Link href={`/admin/orders?tab=${tab.key}`} className="text-[13px] font-medium text-primary hover:underline">
              Clear filters
            </Link>
          )}
        </div>
        <Suspense key={key} fallback={<CardSkeleton rows={6} />}>
          <Rows filters={filters} />
        </Suspense>
      </div>
    </AppShell>
  );
}

async function Tabs({ filters }: { filters: Filters }) {
  let counts: Record<string, number> = {};
  try {
    counts = await getCounts();
  } catch {
    counts = {};
  }
  const extra = new URLSearchParams();
  if (filters.q) extra.set("q", filters.q);
  if (filters.range) for (const [k, v] of new URLSearchParams(rangeQuery(filters.range))) extra.set(k, v);
  const suffix = extra.toString() ? `&${extra}` : "";
  return (
    <nav aria-label="Order status" className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-border px-1">
        {TABS.map((t) => {
          const n = t.statuses.reduce((s, st) => s + (counts[st] ?? 0), 0);
          const on = t.key === filters.tab.key;
          return (
            <li key={t.key}>
              <Link
                href={`/admin/orders?tab=${t.key}${suffix}`}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-2 px-2.5 text-[13px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring md:min-h-9",
                  on ? "border-primary text-primary" : "border-transparent text-fg-2 hover:text-fg",
                )}
              >
                {t.label}
                <span
                  className={cn(
                    "rounded px-1.5 text-xs tabular-nums",
                    n > 0 && (t.key === "review" || t.key === "issues") ? "bg-[#FCEDB9] text-[#A82C00]" : "bg-surface-muted text-fg-2",
                  )}
                >
                  {n}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

async function Rows({ filters }: { filters: Filters }) {
  let rows: BoardRow[];
  let now: number;
  try {
    ({ rows, fetchedAt: now } = await listOrders({ statuses: filters.tab.statuses, q: filters.q, from: filters.range?.from, to: filters.range?.to }));
  } catch {
    return <ErrorState>Could not load orders. Refresh to try again.</ErrorState>;
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Inbox}
        title={`No orders in “${filters.tab.label}”`}
        description={filters.q || filters.range ? "Try clearing the search or date filter." : "New orders appear here automatically."}
      />
    );
  }
  return (
    <Card className="overflow-hidden">
      <Board rows={rows} bulk={filters.tab.bulk} now={now} />
    </Card>
  );
}
