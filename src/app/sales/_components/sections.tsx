import Link from "next/link";
import { ClipboardList, Plus, Store, Wallet } from "lucide-react";
import { Badge, StatusBadge, type Tone } from "@/components/ui/Badge";
import { LinkButton } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Delta } from "@/components/ui/Delta";
import { EmptyState, ErrorState, Stat } from "@/components/ui/Page";
import type { Profile } from "@/lib/auth";
import { inr, istDateTime, num } from "@/lib/format";
import { one } from "@/lib/util";
import { createClient } from "@/lib/supabase/server";
import { CustomerList } from "./CustomerList";
import { getOverview } from "./data";

const headerLink =
  "inline-flex min-h-11 items-center text-sm font-medium text-primary transition-colors duration-150 hover:underline md:min-h-0 motion-reduce:transition-none";

const modeTone: Record<string, Tone> = { cash: "success", upi: "violet", bank: "info", cheque: "warning", other: "neutral" };
const modeLabel: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank", cheque: "Cheque", other: "Other" };

function ModeBadge({ mode }: { mode: string }) {
  return <Badge tone={modeTone[mode] ?? "neutral"}>{modeLabel[mode] ?? mode}</Badge>;
}

const loadError = <ErrorState>Could not load your summary. Try refreshing.</ErrorState>;

export async function KpiSection() {
  const o = await getOverview();
  if (!o) return loadError;
  const k = o.kpis;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
      <Stat label="Orders today" value={num(k.orders_today)} />
      <Stat label="Sales today" value={inr(k.sales_today)} />
      <Stat label="Sales MTD" value={inr(k.sales_mtd)} sub={<Delta cur={k.sales_mtd} prev={k.sales_prev_mtd} label="vs last month" />} />
      <Stat label="Collected today" value={inr(k.collections_today)} />
      <Stat label="Collected MTD" value={inr(k.collections_mtd)} />
      <Stat label="Outstanding" value={inr(k.outstanding)} sub="All my customers" tone={k.outstanding > 0 ? "danger" : undefined} />
    </div>
  );
}

export async function CustomersSection() {
  const o = await getOverview();
  return (
    <Card>
      <CardHeader
        title="My customers"
        description={o ? `${o.customers.length} active · sorted by outstanding` : undefined}
        actions={<Link href="/customers" className={headerLink}>View all</Link>}
      />
      {!o ? (
        <div className="p-4">{loadError}</div>
      ) : !o.customers.length ? (
        <div className="p-4">
          <EmptyState icon={Store} title="No customers assigned" description="Ask your admin to assign shops to you." />
        </div>
      ) : (
        <CustomerList customers={o.customers} />
      )}
    </Card>
  );
}

export async function PaymentsSection() {
  const o = await getOverview();
  return (
    <Card>
      <CardHeader title="Customer payments" description="Last 15 received from my customers" />
      {!o ? (
        <div className="p-4">{loadError}</div>
      ) : (
        <>
          {o.by_mode.length > 0 && (
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 gap-y-1.5 border-b border-border px-4 py-3 text-sm md:px-5">
              <span className="text-xs font-medium text-fg-2">Mode</span>
              <span className="text-right text-xs font-medium text-fg-2">Today</span>
              <span className="text-right text-xs font-medium text-fg-2">MTD</span>
              {o.by_mode.map((m) => (
                <div key={m.mode} className="contents">
                  <span><ModeBadge mode={m.mode} /></span>
                  <span className="text-right tabular-nums text-fg-2">{inr(m.today ?? 0)}</span>
                  <span className="text-right font-medium tabular-nums">{inr(m.mtd)}</span>
                </div>
              ))}
            </div>
          )}
          {!o.payments.length ? (
            <div className="p-4">
              <EmptyState icon={Wallet} title="No payments yet" description="Payments collected from your customers will appear here." />
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {o.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-5">
                  <div className="min-w-0">
                    <Link href={`/customers/${p.customer_id}`} className="block truncate text-sm font-medium text-fg hover:underline" title={p.shop_name}>
                      {p.shop_name}
                    </Link>
                    <p className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                      <span className="tabular-nums">{istDateTime(p.received_at)}</span>
                      {p.reference && <span className="truncate" title={p.reference}>· {p.reference}</span>}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-semibold tabular-nums">{inr(p.amount)}</span>
                    <ModeBadge mode={p.mode} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

export async function RecentOrdersSection({ profile }: { profile: Profile }) {
  const supabase = await createClient();
  let query = supabase
    .from("orders")
    .select("id, order_no, status, grand_total, created_at, customers(shop_name)")
    .order("created_at", { ascending: false })
    .limit(10);
  if (profile.role === "salesman") query = query.eq("salesman_id", profile.id);
  const { data, error } = await query;

  return (
    <Card>
      <CardHeader title="Recent orders" actions={<Link href="/sales/orders" className={headerLink}>View all</Link>} />
      {error ? (
        <div className="p-4"><ErrorState>Could not load orders.</ErrorState></div>
      ) : !data.length ? (
        <div className="p-4">
          <EmptyState
            icon={ClipboardList}
            title="No orders yet"
            description="Orders you place will show up here."
            action={<LinkButton href="/sales/order/new" variant="secondary"><Plus className="size-4" aria-hidden="true" />New order</LinkButton>}
          />
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {data.map((o) => {
            const c = one(o.customers as { shop_name: string } | { shop_name: string }[] | null);
            return (
              <li key={o.id}>
                <Link
                  href={`/sales/orders/${o.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors duration-150 hover:bg-hover/60 motion-reduce:transition-none md:px-5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-fg" title={c?.shop_name}>
                      <span className="tabular-nums text-muted">#{o.order_no}</span> {c?.shop_name}
                    </span>
                    <span className="mt-0.5 block text-xs tabular-nums text-muted">{istDateTime(o.created_at)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-semibold tabular-nums">{inr(Number(o.grand_total))}</span>
                    <StatusBadge status={o.status} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
