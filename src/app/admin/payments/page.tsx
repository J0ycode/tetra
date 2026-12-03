import Link from "next/link";
import { Suspense } from "react";
import { Download, Search, Wallet } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { cn } from "@/components/ui/cn";
import { Input, Select } from "@/components/ui/Field";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/Page";
import { RangePicker } from "@/components/ui/RangePicker";
import { RefreshStamp } from "@/components/ui/RefreshStamp";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { inr, inr0, istDateTime, istTime, num } from "@/lib/format";
import { rangeQuery } from "@/lib/range";
import { n } from "../data";
import { MODE_LABEL, MODES, RowLink, tdClass, thClass } from "../ui";
import { getPayments, parsePaymentFilters, type PaymentFilters } from "./data";
import { VoidButton } from "./VoidButton";

function filterQuery(f: PaymentFilters): string {
  const q = new URLSearchParams(rangeQuery(f.range));
  if (f.mode) q.set("mode", f.mode);
  if (f.salesman) q.set("salesman", f.salesman);
  if (f.q) q.set("q", f.q);
  return q.toString();
}

export default async function Page({ searchParams }: PageProps<"/admin/payments">) {
  const profile = await requireRole("admin");
  const f = parsePaymentFilters(await searchParams);
  const fq = filterQuery(f);

  return (
    <AppShell profile={profile} title="Payments">
      <PageHeader title="Payments" description={`Customer collections · ${f.range.label}`} actions={<RefreshStamp at={istTime()} />} />
      <div className="space-y-4 md:space-y-6">
        <RangePicker preset={f.range.preset} from={f.range.from} to={f.range.to} />
        <Suspense key={fq} fallback={<CardSkeleton rows={8} />}>
          <Register f={f} fq={fq} />
        </Suspense>
      </div>
    </AppShell>
  );
}

async function Register({ f, fq }: { f: PaymentFilters; fq: string }) {
  const data = await getPayments(f, 500);
  if (!data) return <ErrorState>Could not load payments. Refresh to try again.</ErrorState>;
  const filtered = Boolean(f.mode || f.salesman || f.q);

  return (
    <Card>
      <form className="flex flex-wrap items-end gap-2 border-b border-border px-4 py-3 md:px-5" role="search" aria-label="Filter payments">
        <input type="hidden" name="range" value={f.range.preset} />
        {f.range.preset === "custom" && <><input type="hidden" name="from" value={f.range.from} /><input type="hidden" name="to" value={f.range.to} /></>}
        <div className="relative min-w-48 flex-1">
          <label htmlFor="pay-q" className="sr-only">Search customer, phone or reference</label>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input id="pay-q" name="q" type="search" defaultValue={f.q} placeholder="Customer, phone or reference" className="pl-9" />
        </div>
        <div>
          <label htmlFor="pay-mode" className="sr-only">Mode</label>
          <Select id="pay-mode" name="mode" defaultValue={f.mode ?? ""}>
            <option value="">All modes</option>
            {MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
          </Select>
        </div>
        <div>
          <label htmlFor="pay-by" className="sr-only">Received by</label>
          <Select id="pay-by" name="salesman" defaultValue={f.salesman ?? ""}>
            <option value="">Anyone</option>
            {data.salesmen.map((s) => <option key={s.id} value={s.id}>{s.name || "Unnamed"}</option>)}
          </Select>
        </div>
        <Button type="submit" variant="secondary">Apply</Button>
        {filtered && <Link href={`/admin/payments?${rangeQuery(f.range)}`} className="inline-flex min-h-11 items-center px-1 text-[13px] font-medium text-primary hover:underline md:min-h-9">Clear</Link>}
      </form>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border px-4 py-3 md:px-5">
        <div>
          <p className="text-xs text-fg-2">Total collected</p>
          <p className="text-xl font-semibold tracking-tight tabular-nums">{inr(n(data.total))}</p>
        </div>
        <ul className="flex flex-wrap gap-1.5" aria-label="Totals by mode">
          {MODES.filter((m) => data.by_mode[m]).map((m) => (
            <li key={m}><Badge>{MODE_LABEL[m]} <span className="tabular-nums">{inr0(n(data.by_mode[m]))}</span></Badge></li>
          ))}
        </ul>
        <a
          href={`/admin/payments/export.csv?${fq}`}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[13px] font-medium text-fg transition-colors duration-150 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Download className="size-3.5" aria-hidden="true" /> Export CSV
        </a>
      </div>

      {data.rows.length === 0 ? (
        <div className="p-4 md:p-5">
          <EmptyState
            icon={Wallet}
            title="No payments found"
            description={filtered ? "No payments match these filters." : "No payments were recorded in this period."}
            action={
              filtered
                ? <Link href={`/admin/payments?${rangeQuery(f.range)}`} className="text-[13px] font-medium text-primary hover:underline">Clear filters</Link>
                : <Link href="/admin/payments?range=lastmonth" className="text-[13px] font-medium text-primary hover:underline">View last month</Link>
            }
          />
        </div>
      ) : (
        <>
          <CardHeader title={`${num(data.count)} payments`} description={data.count > data.rows.length ? `Showing latest ${data.rows.length}. Export CSV for all.` : undefined} />
          <div className="hidden max-h-[36rem] overflow-auto md:block">
            <table className="w-full">
              <caption className="sr-only">Payments</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={cn(thClass, "text-left")}>Date</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Customer</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Mode</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Reference</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Received by</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Amount</th>
                  <th scope="col" className={cn(thClass, "w-20 text-right")}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((p) => (
                  <tr key={p.id} className="group relative transition-colors duration-150 hover:bg-surface-muted motion-reduce:transition-none">
                    <td className={cn(tdClass, "text-fg-2 tabular-nums whitespace-nowrap")}>{istDateTime(p.received_at)}</td>
                    <td className={tdClass}>
                      <Link href={`/customers/${p.customer_id}`} className="block max-w-64 truncate font-medium after:absolute after:inset-0 focus-visible:outline-none group-has-[:focus-visible]:underline" title={p.shop}>{p.shop}</Link>
                    </td>
                    <td className={tdClass}><Badge>{MODE_LABEL[p.mode] ?? p.mode}</Badge></td>
                    <td className={cn(tdClass, "text-fg-2")}><span className="block max-w-48 truncate" title={p.reference ?? undefined}>{p.reference ?? "—"}</span></td>
                    <td className={cn(tdClass, "text-fg-2")}>{p.received_by ?? "—"}</td>
                    <td className={cn(tdClass, "text-right font-medium tabular-nums", p.voided_at && "text-fg-2 line-through")}>{inr(n(p.amount))}</td>
                    <td className={cn(tdClass, "text-right")}>
                      {p.voided_at
                        ? <span title={p.void_reason ?? undefined}><Badge tone="danger">Voided</Badge></span>
                        : <VoidButton id={p.id} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-border md:hidden">
            {data.rows.map((p) => (
              <RowLink
                key={p.id}
                href={`/customers/${p.customer_id}`}
                title={p.shop}
                meta={`${istDateTime(p.received_at)} · ${MODE_LABEL[p.mode] ?? p.mode}${p.received_by ? ` · ${p.received_by}` : ""}${p.voided_at ? " · Voided" : ""}`}
                value={inr(n(p.amount))}
                valueSub={p.reference ?? undefined}
              />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
