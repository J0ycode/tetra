import Link from "next/link";
import { ClipboardList, Plus } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { StatusBadge, statusLabel } from "@/components/ui/Badge";
import { LinkButton } from "@/components/ui/Button";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/Page";
import { requireRole } from "@/lib/auth";
import { inr } from "@/lib/gst";
import { one } from "@/lib/util";
import { createClient } from "@/lib/supabase/server";

const STATUSES = [
  "placed", "needs_review", "confirmed", "packing", "packed", "invoiced", "dispatched", "delivered", "cancelled",
] as const;

export default async function Page({ searchParams }: PageProps<"/sales/orders">) {
  const profile = await requireRole("salesman", "admin");
  const { status } = await searchParams;
  const filter = STATUSES.find((s) => s === status) ?? null;
  const supabase = await createClient();

  let query = supabase
    .from("orders")
    .select("id, order_no, status, grand_total, created_at, customers(shop_name)")
    .order("created_at", { ascending: false })
    .limit(200);
  if (profile.role === "salesman") query = query.eq("salesman_id", profile.id);
  if (filter) query = query.eq("status", filter);
  const { data: orders, error } = await query;

  const chips: { value: string | null; label: string }[] = [{ value: null, label: "All" }, ...STATUSES.map((v) => ({ value: v, label: statusLabel(v) }))];

  return (
    <AppShell profile={profile} title="Orders">
      <PageHeader
        title="My orders"
        description="Track order status from placement to delivery."
        actions={
          <LinkButton href="/sales/order/new" className="hidden md:inline-flex">
            <Plus className="size-4" aria-hidden="true" />
            New order
          </LinkButton>
        }
      />
      <div className="space-y-4">
        <nav aria-label="Filter by status" className="scrollbar-none -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <ul className="flex w-max gap-2">
            {chips.map((c) => {
              const on = c.value === filter;
              return (
                <li key={c.label}>
                  <Link
                    href={c.value ? `/sales/orders?status=${c.value}` : "/sales/orders"}
                    aria-current={on ? "page" : undefined}
                    className={
                      on
                        ? "inline-flex min-h-11 items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-fg md:min-h-9"
                        : "inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-sm font-medium text-fg hover:bg-surface-muted md:min-h-9"
                    }
                  >
                    {c.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {error ? (
          <ErrorState>Could not load orders.</ErrorState>
        ) : !orders?.length ? (
          <EmptyState icon={ClipboardList} title="No orders found" description={filter ? "No orders with this status." : "Orders you place will show up here."} />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {orders.map((o) => {
              const c = one(o.customers as { shop_name: string } | { shop_name: string }[] | null);
              return (
                <li key={o.id}>
                  <Link href={`/sales/orders/${o.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-muted/60 md:px-5">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-fg">
                        <span className="tabular-nums text-muted">#{o.order_no}</span> {c?.shop_name}
                      </span>
                      <span className="mt-1 flex items-center gap-2 text-xs text-muted">
                        <StatusBadge status={o.status} />
                        <span className="tabular-nums">{new Date(o.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{inr(Number(o.grand_total))}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
