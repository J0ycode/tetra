import Link from "next/link";
import { ArrowDown, ArrowUp, Phone } from "lucide-react";
import { Badge, statusLabel } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { cn } from "@/components/ui/cn";
import { Delta } from "@/components/ui/Delta";
import { Kpi } from "@/components/ui/Kpi";
import { ErrorState } from "@/components/ui/Page";
import { age, inr, inr0, inrCompact, istDateTime, num } from "@/lib/format";
import { rangeQuery, type DateRange } from "@/lib/range";
import { getAdminDashboard, n, trendWindow, type SalesmanRow } from "./data";
import { SalesTrend } from "./SalesTrend";
import { Empty, HeaderLink, MODE_LABEL, MODES, RowLink, tdClass, thClass } from "./ui";

function LoadError() {
  return <ErrorState>Could not load this section. Refresh to try again.</ErrorState>;
}

export async function KpiRow({ range }: { range: DateRange }) {
  const d = await getAdminDashboard(range);
  if (!d) return <LoadError />;
  const k = d.kpis;
  const rq = rangeQuery(range);
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Kpi label="Sales" value={inrCompact(n(k.sales))} full={inr(n(k.sales))} href="/sales/orders" sub={<Delta cur={n(k.sales)} prev={n(k.sales_prev)} />} />
      <Kpi label="Orders" value={num(k.orders)} href="/sales/orders" sub={<Delta cur={k.orders} prev={k.orders_prev} />} />
      <Kpi label="Collections" value={inrCompact(n(k.collections))} full={inr(n(k.collections))} href={`/admin/payments?${rq}`} sub={<Delta cur={n(k.collections)} prev={n(k.collections_prev)} />} />
      <Kpi
        label="Today"
        value={inrCompact(n(k.sales_today))}
        full={inr(n(k.sales_today))}
        href="/sales/orders"
        sub={`${num(k.orders_today)} ${k.orders_today === 1 ? "order" : "orders"} · excl. cancelled`}
      />
      <Kpi
        label="Needs review"
        value={num(k.needs_review)}
        tone={k.needs_review ? "warning" : undefined}
        href="/sales/orders?status=needs_review"
        sub={k.needs_review ? "Waiting for approval" : "All clear"}
      />
      <Kpi
        label="Receivables"
        value={inrCompact(n(k.receivables))}
        full={inr(n(k.receivables))}
        href="#receivables"
        tone={k.over_limit ? "danger" : undefined}
        sub={`${num(k.receivable_customers)} customers · ${num(k.over_limit)} over limit`}
      />
    </div>
  );
}

const PIPELINE = [
  { status: "placed", color: "bg-info" },
  { status: "needs_review", color: "bg-warning" },
  { status: "confirmed", color: "bg-primary" },
  { status: "packing", color: "bg-[#7A2BC9]" },
  { status: "packed", color: "bg-[#B4AFFF]" },
  { status: "invoiced", color: "bg-[#00695C]" },
  { status: "dispatched", color: "bg-success" },
] as const;

export async function Pipeline({ range }: { range: DateRange }) {
  const d = await getAdminDashboard(range);
  if (!d) return <LoadError />;
  const total = PIPELINE.reduce((s, p) => s + (d.pipeline[p.status] ?? 0), 0);
  return (
    <Card>
      <CardHeader title="Order pipeline" description={`${num(total)} open orders, all dates`} actions={<HeaderLink href="/sales/orders">All orders</HeaderLink>} />
      <div className="p-4 md:p-5">
        {total === 0 ? (
          <p className="text-[13px] text-fg-2">No open orders. New orders from salesmen will appear here.</p>
        ) : (
          <div className="flex h-2 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
            {PIPELINE.map((p) => {
              const c = d.pipeline[p.status] ?? 0;
              return c ? <span key={p.status} className={cn(p.color, "h-full border-r-2 border-surface last:border-r-0")} style={{ width: `${(c / total) * 100}%` }} /> : null;
            })}
          </div>
        )}
        <ul className="mt-3 grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-7">
          {PIPELINE.map((p) => {
            const c = d.pipeline[p.status] ?? 0;
            return (
              <li key={p.status}>
                <Link
                  href={`/sales/orders?status=${p.status}`}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors duration-150 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
                >
                  <span className={cn("size-2 shrink-0 rounded-full", p.color)} aria-hidden="true" />
                  <span className="truncate text-[13px] text-fg-2">{statusLabel(p.status)}</span>
                  <span className={cn("ml-auto text-[13px] font-semibold tabular-nums", c ? "text-fg" : "text-muted")}>{c}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

export async function Trend({ range }: { range: DateRange }) {
  const d = await getAdminDashboard(range);
  if (!d) return <LoadError />;
  const points = d.trend.map((p) => ({ date: p.date, sales: n(p.sales), orders: p.orders }));
  const total = points.reduce((s, p) => s + p.sales, 0);
  const w = trendWindow(range);
  return (
    <Card className="lg:col-span-2">
      <CardHeader title="Daily sales" description={`${points.length} days to ${w.to} · ${inr0(total)} excl. cancelled`} />
      <div className="px-4 pt-8 pb-4 md:px-5">
        {total === 0 ? <Empty>No sales in this period.</Empty> : <SalesTrend points={points} />}
      </div>
    </Card>
  );
}

export async function Attention({ range }: { range: DateRange }) {
  const d = await getAdminDashboard(range);
  if (!d) return <LoadError />;
  const count = d.needs_review.length + d.short_skus.length + d.over_limit.length;
  return (
    <Card id="attention">
      <CardHeader title="Needs attention" description={count ? `${count} items` : undefined} />
      {count === 0 ? (
        <Empty>Nothing needs attention right now.</Empty>
      ) : (
        <div className="divide-y divide-border">
          {d.needs_review.length > 0 && (
            <Group title="Orders to review" href="/sales/orders?status=needs_review">
              {d.needs_review.map((o) => (
                <RowLink
                  key={o.id}
                  href={`/sales/orders/${o.id}`}
                  title={<><span className="text-muted tabular-nums">#{o.order_no}</span> <span title={o.shop}>{o.shop}</span></>}
                  meta={`${o.salesman ?? "—"} · ${age(o.created_at)} ago`}
                  value={inr0(n(o.total))}
                />
              ))}
            </Group>
          )}
          {d.short_skus.length > 0 && (
            <Group title="Short for open orders">
              {d.short_skus.map((s) => (
                <RowLink key={s.id} href={`/products/${s.id}`} title={s.name} meta={`${s.sku} · ${s.orders} orders waiting`} value={<span className="text-danger">−{num(s.shortfall)}</span>} valueSub={`${num(s.on_hand)} on hand`} />
              ))}
            </Group>
          )}
          {d.over_limit.length > 0 && (
            <Group title="Over credit limit">
              {d.over_limit.map((c) => (
                <RowLink key={c.id} href={`/customers/${c.id}`} title={c.shop} meta={`Limit ${inr0(n(c.credit_limit))}`} value={inr0(n(c.outstanding))} valueSub={<span className="text-danger">+{inr0(n(c.excess))}</span>} />
              ))}
            </Group>
          )}
        </div>
      )}
    </Card>
  );
}

function Group({ title, href, children }: { title: string; href?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-center justify-between px-4 pt-3 pb-1 md:px-5">
        <h3 className="text-xs font-medium text-fg-2">{title}</h3>
        {href && <HeaderLink href={href}>View</HeaderLink>}
      </div>
      <ul className="pb-1">{children}</ul>
    </section>
  );
}

type SortKey = "name" | "orders" | "value" | "aov" | "coverage" | "collections" | "outstanding" | "needs_review";
const SORT_KEYS: SortKey[] = ["name", "orders", "value", "aov", "coverage", "collections", "outstanding", "needs_review"];
const aov = (s: SalesmanRow) => (s.orders ? n(s.value) / s.orders : 0);
const coverage = (s: SalesmanRow) => (s.customers_assigned ? s.customers_ordered / s.customers_assigned : 0);
const sortVal: Record<SortKey, (s: SalesmanRow) => number | string> = {
  name: (s) => s.name.toLowerCase(),
  orders: (s) => s.orders,
  value: (s) => n(s.value),
  aov,
  coverage,
  collections: (s) => n(s.collections),
  outstanding: (s) => n(s.outstanding),
  needs_review: (s) => s.needs_review,
};

function Th({ k, cur, asc, rq, children, right }: { k: SortKey; cur: SortKey; asc: boolean; rq: string; children: string; right?: boolean }) {
  const on = cur === k;
  const nextDir = on && !asc ? "asc" : "desc";
  return (
    <th scope="col" aria-sort={on ? (asc ? "ascending" : "descending") : "none"} className={cn(thClass, right ? "text-right" : "text-left")}>
      <Link href={`/admin?${rq}&sort=${k}&dir=${k === "name" && !on ? "asc" : nextDir}#salesmen`} scroll={false} className={cn("inline-flex items-center gap-1 rounded hover:text-fg focus-visible:outline-2 focus-visible:outline-ring", on && "text-fg")}>
        {children}
        {on && (asc ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />)}
      </Link>
    </th>
  );
}

export async function Salesmen({ range, sort, dir }: { range: DateRange; sort?: string; dir?: string }) {
  const d = await getAdminDashboard(range);
  if (!d) return <LoadError />;
  const key: SortKey = SORT_KEYS.find((k) => k === sort) ?? "value";
  const asc = dir === "asc";
  const rows = [...d.salesmen].sort((a, b) => {
    const x = sortVal[key](a);
    const y = sortVal[key](b);
    return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1);
  });
  const totalValue = d.salesmen.reduce((s, r) => s + n(r.value), 0);
  const rank = new Map([...d.salesmen].sort((a, b) => n(b.value) - n(a.value)).map((s, i) => [s.id, i + 1]));
  const rq = rangeQuery(range);

  return (
    <Card id="salesmen">
      <CardHeader title="Salesman performance" description={`${range.label} · rank by sales value`} />
      {rows.length === 0 ? (
        <Empty action={<HeaderLink href="/customers">Assign customers</HeaderLink>}>No active salesmen yet.</Empty>
      ) : (
        <>
          <div className="hidden max-h-[28rem] overflow-auto md:block">
            <table className="w-full">
              <caption className="sr-only">Salesman performance, sortable</caption>
              <thead>
                <tr className="border-b border-border">
                  <Th cur={key} asc={asc} rq={rq} k="name">Salesman</Th>
                  <Th cur={key} asc={asc} rq={rq} k="value" right>Sales</Th>
                  <Th cur={key} asc={asc} rq={rq} k="orders" right>Orders</Th>
                  <Th cur={key} asc={asc} rq={rq} k="aov" right>Avg order</Th>
                  <Th cur={key} asc={asc} rq={rq} k="coverage" right>Customers</Th>
                  <Th cur={key} asc={asc} rq={rq} k="collections" right>Collected</Th>
                  <Th cur={key} asc={asc} rq={rq} k="outstanding" right>Outstanding</Th>
                  <Th cur={key} asc={asc} rq={rq} k="needs_review" right>Review</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((s) => {
                  const share = totalValue ? n(s.value) / totalValue : 0;
                  return (
                    <tr key={s.id} className="group relative transition-colors duration-150 hover:bg-surface-muted motion-reduce:transition-none">
                      <td className={tdClass}>
                        <Link href={`/admin/salesmen/${s.id}?${rq}`} className="flex items-center gap-2 font-medium after:absolute after:inset-0 focus-visible:outline-none group-has-[:focus-visible]:underline">
                          <span className="w-5 text-xs text-muted tabular-nums">{rank.get(s.id)}</span>
                          <span className="max-w-48 truncate" title={s.name}>{s.name || "Unnamed"}</span>
                        </Link>
                      </td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>
                        <span className="font-medium">{inr0(n(s.value))}</span>
                        <span className="mt-1 ml-auto block h-1 w-20 overflow-hidden rounded-full bg-surface-muted" title={`${(share * 100).toFixed(1)}% of total`}>
                          <span className="block h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} />
                        </span>
                      </td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{num(s.orders)}<span className="block text-xs text-muted">{num(s.orders_today)} today</span></td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{s.orders ? inr0(aov(s)) : "—"}</td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{s.customers_ordered}<span className="text-muted">/{s.customers_assigned}</span></td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{inr0(n(s.collections))}</td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{inr0(n(s.outstanding))}</td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{s.needs_review ? <Badge tone="warning">{s.needs_review}</Badge> : <span className="text-muted">0</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-border md:hidden">
            {rows.map((s) => (
              <RowLink
                key={s.id}
                href={`/admin/salesmen/${s.id}?${rq}`}
                title={<><span className="text-muted tabular-nums">{rank.get(s.id)}.</span> {s.name || "Unnamed"}</>}
                meta={`${s.orders} orders · ${s.customers_ordered}/${s.customers_assigned} customers${s.needs_review ? ` · ${s.needs_review} to review` : ""}`}
                value={inr0(n(s.value))}
                valueSub={`Collected ${inr0(n(s.collections))}`}
              />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

export async function TopLists({ range }: { range: DateRange }) {
  const d = await getAdminDashboard(range);
  if (!d) return <LoadError />;
  return (
    <>
      <Card>
        <CardHeader title="Top products" description={`${range.label} · by value excl. GST`} />
        {d.top_products.length === 0 ? (
          <Empty>No products sold in this period.</Empty>
        ) : (
          <ol className="py-1">
            {d.top_products.map((p) => (
              <RowLink key={p.id} href={`/products/${p.id}`} title={p.name} meta={`${num(p.qty)} ${p.unit}`} value={inr0(n(p.value))} />
            ))}
          </ol>
        )}
      </Card>
      <Card>
        <CardHeader title="Top customers" description={`${range.label} · by order value`} />
        {d.top_customers.length === 0 ? (
          <Empty>No customer orders in this period.</Empty>
        ) : (
          <ol className="py-1">
            {d.top_customers.map((c) => (
              <RowLink key={c.id} href={`/customers/${c.id}`} title={c.shop} meta={`${c.orders} ${c.orders === 1 ? "order" : "orders"}`} value={inr0(n(c.value))} />
            ))}
          </ol>
        )}
      </Card>
      <Card>
        <CardHeader title="Low stock" description="Available at or below reorder level" actions={<HeaderLink href="/products">Products</HeaderLink>} />
        {d.low_stock.length === 0 ? (
          <Empty>All products are above reorder level.</Empty>
        ) : (
          <ul className="py-1">
            {d.low_stock.map((p) => (
              <RowLink
                key={p.id}
                href={`/products/${p.id}`}
                title={p.name}
                meta={`${p.sku} · reorder at ${num(p.reorder_level)}`}
                value={p.available <= 0 ? <Badge tone="danger">Out</Badge> : <Badge tone="warning">{num(p.available)} left</Badge>}
              />
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

const BUCKETS = [
  { key: "d0_15", label: "0–15 days", color: "bg-success" },
  { key: "d16_30", label: "16–30 days", color: "bg-warning" },
  { key: "d31_60", label: "31–60 days", color: "bg-[#E5662B]" },
  { key: "d60_plus", label: "60+ days", color: "bg-danger" },
] as const;

export async function Receivables({ range }: { range: DateRange }) {
  const d = await getAdminDashboard(range);
  if (!d) return <LoadError />;
  const total = BUCKETS.reduce((s, b) => s + n(d.ageing[b.key]), 0);
  return (
    <Card id="receivables">
      <CardHeader title="Receivables ageing" description="Unpaid ledger debits by age, payments applied oldest first. Debits are opening balances and adjustments until invoicing is live." />
      {total === 0 ? (
        <Empty>No outstanding receivables.</Empty>
      ) : (
        <div className="p-4 md:p-5">
          <p className="text-[22px] font-semibold tracking-tight tabular-nums">{inr0(total)}</p>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
            {BUCKETS.map((b) => (n(d.ageing[b.key]) ? <span key={b.key} className={cn(b.color, "h-full border-r-2 border-surface last:border-r-0")} style={{ width: `${(n(d.ageing[b.key]) / total) * 100}%` }} /> : null))}
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            {BUCKETS.map((b) => (
              <div key={b.key}>
                <dt className="flex items-center gap-1.5 text-xs text-fg-2"><span className={cn("size-2 rounded-full", b.color)} aria-hidden="true" />{b.label}</dt>
                <dd className="mt-0.5 text-[13px] font-medium tabular-nums">{inr0(n(d.ageing[b.key]))}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {d.overdue.length > 0 && (
        <div className="border-t border-border">
          <h3 className="px-4 pt-3 pb-1 text-xs font-medium text-fg-2 md:px-5">Most overdue (past credit days)</h3>
          <ul className="pb-1">
            {d.overdue.map((c) => (
              <li key={c.id} className="flex items-center gap-2 pr-2 md:pr-3">
                <ul className="min-w-0 flex-1">
                  <RowLink href={`/customers/${c.id}`} title={c.shop} meta={`Oldest ${c.oldest_days} days · terms ${c.credit_days} days`} value={<span className="text-danger">{inr0(n(c.overdue))}</span>} />
                </ul>
                {c.phone && (
                  <a href={`tel:${c.phone}`} aria-label={`Call ${c.shop}`} title={c.phone} className="grid size-9 shrink-0 place-items-center rounded-md border border-border text-fg-2 transition-colors duration-150 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-ring">
                    <Phone className="size-3.5" aria-hidden="true" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

export async function RecentPayments({ range }: { range: DateRange }) {
  const d = await getAdminDashboard(range);
  if (!d) return <LoadError />;
  const todayTotal = Object.values(d.payments_today).reduce<number>((s, v) => s + n(v), 0);
  return (
    <Card>
      <CardHeader title="Recent payments" description={`Today ${inr0(todayTotal)}`} actions={<HeaderLink href={`/admin/payments?${rangeQuery(range)}`}>All payments</HeaderLink>} />
      {todayTotal > 0 && (
        <ul className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2.5 md:px-5" aria-label="Today by mode">
          {MODES.filter((m) => d.payments_today[m]).map((m) => (
            <li key={m}><Badge>{MODE_LABEL[m]} <span className="tabular-nums">{inr0(n(d.payments_today[m]))}</span></Badge></li>
          ))}
        </ul>
      )}
      {d.payments.length === 0 ? (
        <Empty>No payments recorded yet. Salesmen record collections from the customer page.</Empty>
      ) : (
        <ul className="py-1">
          {d.payments.map((p) => (
            <RowLink
              key={p.id}
              href={`/customers/${p.customer_id}`}
              title={p.shop}
              meta={`${istDateTime(p.received_at)} · ${MODE_LABEL[p.mode] ?? p.mode}${p.received_by ? ` · ${p.received_by}` : ""}`}
              value={inr(n(p.amount))}
              valueSub={p.reference ?? undefined}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}
