import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChevronLeft, Download, Phone } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Badge, StatusBadge, statusLabel } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { cn } from "@/components/ui/cn";
import { Delta } from "@/components/ui/Delta";
import { Kpi } from "@/components/ui/Kpi";
import { ErrorState, PageHeader } from "@/components/ui/Page";
import { RangePicker } from "@/components/ui/RangePicker";
import { RefreshStamp } from "@/components/ui/RefreshStamp";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { inr, inr0, inrCompact, istDate, istDateTime, istTime, num } from "@/lib/format";
import { parseRange, rangeQuery, type DateRange } from "@/lib/range";
import { createClient } from "@/lib/supabase/server";
import { n, type Money } from "../../data";
import { Empty, HeaderLink, RowLink, tdClass, thClass } from "../../ui";
import { getSalesmanOrders, isUuid, ORDER_STATUSES, parseStatus, type OrderStatus } from "./data";

type Detail = {
  profile: { id: string; name: string; phone: string | null; role: string; active: boolean } | null;
  kpis: {
    sales: Money; sales_prev: Money; orders: number; orders_prev: number; sales_today: Money; orders_today: number;
    customers_ordered: number; customers_assigned: number; collections: Money; collections_prev: Money; outstanding: Money; needs_review: number;
  };
  customers: { id: string; shop: string; phone: string | null; credit_limit: Money; outstanding: Money; available_credit: Money; last_order: string | null }[];
};

async function getDetail(id: string, r: DateRange) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_salesman", { p_id: id, p_from: r.from, p_to: r.to, p_prev_from: r.prevFrom, p_prev_to: r.prevTo });
  if (error) {
    console.error("admin_salesman", error.message);
    return null;
  }
  return data as Detail;
}

export default async function Page({ params, searchParams }: PageProps<"/admin/salesmen/[id]">) {
  const profile = await requireRole("admin");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();
  const range = parseRange(sp);
  const status = parseStatus(sp.status);
  const detail = await getDetail(id, range);
  if (detail && !detail.profile) notFound();
  const name = detail?.profile?.name || "Salesman";

  return (
    <AppShell profile={profile} title={name}>
      <Link href={`/admin?${rangeQuery(range)}#salesmen`} className="mb-2 inline-flex min-h-11 items-center gap-1 text-[13px] text-fg-2 hover:text-fg md:min-h-0">
        <ChevronLeft className="size-4" aria-hidden="true" /> Dashboard
      </Link>
      <PageHeader
        title={name}
        description={detail?.profile ? <>{detail.profile.phone ?? "No phone"} · {detail.profile.active ? "Active" : "Inactive"} · {range.label}</> : range.label}
        actions={<RefreshStamp at={istTime()} />}
      />
      {!detail ? (
        <ErrorState>Could not load this salesman. Refresh to try again.</ErrorState>
      ) : (
        <div className="space-y-4 md:space-y-6">
          <RangePicker preset={range.preset} from={range.from} to={range.to} />
          <Kpis d={detail} range={range} id={id} />
          <Suspense key={`${range.from}${range.to}${status}`} fallback={<CardSkeleton rows={6} />}>
            <Orders id={id} range={range} status={status} />
          </Suspense>
          <Customers d={detail} />
        </div>
      )}
    </AppShell>
  );
}

function Kpis({ d, range, id }: { d: Detail; range: DateRange; id: string }) {
  const k = d.kpis;
  const aov = k.orders ? n(k.sales) / k.orders : 0;
  const base = `/admin/salesmen/${id}?${rangeQuery(range)}`;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Sales" value={inrCompact(n(k.sales))} full={inr(n(k.sales))} href={`${base}#orders`} sub={<Delta cur={n(k.sales)} prev={n(k.sales_prev)} />} />
        <Kpi label="Orders" value={num(k.orders)} href={`${base}#orders`} sub={<Delta cur={k.orders} prev={k.orders_prev} />} />
        <Kpi label="Avg order" value={k.orders ? inrCompact(aov) : "—"} full={k.orders ? inr(aov) : undefined} sub={`Today ${inr0(n(k.sales_today))} · ${k.orders_today} orders`} />
        <Kpi label="Customers ordered" value={<>{k.customers_ordered}<span className="text-muted">/{k.customers_assigned}</span></>} href="#customers" sub="Ordered / assigned" />
        <Kpi label="Collected" value={inrCompact(n(k.collections))} full={inr(n(k.collections))} href={`/admin/payments?${rangeQuery(range)}&salesman=${id}`} sub={<Delta cur={n(k.collections)} prev={n(k.collections_prev)} />} />
        <Kpi
          label="Outstanding"
          value={inrCompact(n(k.outstanding))}
          full={inr(n(k.outstanding))}
          href="#customers"
          sub={k.needs_review ? <Badge tone="warning">{k.needs_review} to review</Badge> : "Across their customers"}
        />
    </div>
  );
}

async function Orders({ id, range, status }: { id: string; range: DateRange; status: OrderStatus | null }) {
  const rows = await getSalesmanOrders(id, range, status, 200);
  const rq = rangeQuery(range);
  const chips: (OrderStatus | null)[] = [null, ...ORDER_STATUSES];
  return (
    <Card id="orders">
      <CardHeader
        title="Orders"
        description={rows ? `${rows.length === 200 ? "Latest 200" : num(rows.length)} · ${range.label}` : undefined}
        actions={
          <a
            href={`/admin/salesmen/${id}/orders.csv?${rq}${status ? `&status=${status}` : ""}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[13px] font-medium text-fg transition-colors duration-150 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Download className="size-3.5" aria-hidden="true" /> Export CSV
          </a>
        }
      />
      <nav aria-label="Filter by status" className="scrollbar-none overflow-x-auto border-b border-border px-4 py-2 md:px-5">
        <ul className="flex gap-1">
          {chips.map((c) => (
            <li key={c ?? "all"}>
              <Link
                href={`/admin/salesmen/${id}?${rq}${c ? `&status=${c}` : ""}#orders`}
                scroll={false}
                aria-current={status === c ? "true" : undefined}
                className={cn(
                  "inline-flex h-7 items-center rounded-md px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring",
                  status === c ? "bg-primary-soft text-primary" : "text-fg-2 hover:bg-hover hover:text-fg",
                )}
              >
                {c ? statusLabel(c) : "All"}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {!rows ? (
        <div className="p-4"><ErrorState>Could not load orders.</ErrorState></div>
      ) : rows.length === 0 ? (
        <Empty action={status ? <HeaderLink href={`/admin/salesmen/${id}?${rq}#orders`}>Clear status filter</HeaderLink> : <HeaderLink href={`/admin/salesmen/${id}?range=lastmonth#orders`}>Try last month</HeaderLink>}>
          No orders match these filters.
        </Empty>
      ) : (
        <>
          <div className="hidden max-h-[32rem] overflow-auto md:block">
            <table className="w-full">
              <caption className="sr-only">Orders by this salesman</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={cn(thClass, "text-left")}>Order</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Date</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Shop</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Status</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Items</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((o) => (
                  <tr key={o.id} className="group relative transition-colors duration-150 hover:bg-surface-muted motion-reduce:transition-none">
                    <td className={tdClass}>
                      <Link href={`/sales/orders/${o.id}`} className="font-medium tabular-nums after:absolute after:inset-0 focus-visible:outline-none group-has-[:focus-visible]:underline">#{o.order_no}</Link>
                    </td>
                    <td className={cn(tdClass, "text-fg-2 tabular-nums")}>{istDateTime(o.created_at)}</td>
                    <td className={tdClass}><span className="block max-w-64 truncate" title={o.shop}>{o.shop}</span></td>
                    <td className={tdClass}><StatusBadge status={o.status} /></td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{o.items}</td>
                    <td className={cn(tdClass, "text-right font-medium tabular-nums")}>{inr(n(o.total))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-border md:hidden">
            {rows.map((o) => (
              <RowLink
                key={o.id}
                href={`/sales/orders/${o.id}`}
                title={<><span className="text-muted tabular-nums">#{o.order_no}</span> {o.shop}</>}
                meta={<span className="inline-flex items-center gap-1.5"><StatusBadge status={o.status} /> {istDateTime(o.created_at)} · {o.items} items</span>}
                value={inr0(n(o.total))}
              />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function Customers({ d }: { d: Detail }) {
  const today = istDate();
  return (
    <Card id="customers">
      <CardHeader title="Customers" description={`${d.customers.length} assigned · sorted by outstanding`} />
      {d.customers.length === 0 ? (
        <Empty action={<HeaderLink href="/customers">Assign customers</HeaderLink>}>No customers assigned.</Empty>
      ) : (
        <ul className="divide-y divide-border">
          {d.customers.map((c) => {
            const over = n(c.available_credit) < 0;
            return (
              <li key={c.id} className="flex items-center gap-2 pr-2 md:pr-3">
                <ul className="min-w-0 flex-1">
                  <RowLink
                    href={`/customers/${c.id}`}
                    title={<>{c.shop} {over && <Badge tone="danger">Over limit</Badge>}</>}
                    meta={c.last_order ? `Last order ${istDate(c.last_order) === today ? "today" : istDateTime(c.last_order)}` : "No orders yet"}
                    value={n(c.outstanding) > 0 ? inr0(n(c.outstanding)) : <span className="text-muted">₹0</span>}
                    valueSub={`Limit ${inr0(n(c.credit_limit))}`}
                  />
                </ul>
                {c.phone && (
                  <a href={`tel:${c.phone}`} aria-label={`Call ${c.shop}`} title={c.phone} className="grid size-9 shrink-0 place-items-center rounded-md border border-border text-fg-2 transition-colors duration-150 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-ring">
                    <Phone className="size-3.5" aria-hidden="true" />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
