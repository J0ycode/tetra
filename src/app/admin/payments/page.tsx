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
import { PAY_STATUS, PaymentStatusBadge, receiptLabel } from "@/app/sales/collections/status";
import { getPayments, getPendingPayments, parsePaymentFilters, type PaymentFilters, type PaymentStatusRow } from "./data";
import { VerifyActions } from "./VerifyActions";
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
  const sp = await searchParams;
  const f = parsePaymentFilters(sp);
  const fq = filterQuery(f);
  const verifyTab = sp.tab === "verify";
  const tabClass = (active: boolean) =>
    cn("inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium md:min-h-9", active ? "border-primary text-fg" : "border-transparent text-fg-2 hover:text-fg");

  return (
    <AppShell profile={profile} title="Payments">
      <PageHeader title="Payments" description={`Customer collections · ${f.range.label}`} actions={<RefreshStamp at={istTime()} />} />
      <nav aria-label="Payment views" className="mb-4 flex gap-1 border-b border-border">
        <Link href={`/admin/payments?${fq}`} aria-current={verifyTab ? undefined : "page"} className={tabClass(!verifyTab)}>All payments</Link>
        <Link href="/admin/payments?tab=verify" aria-current={verifyTab ? "page" : undefined} className={tabClass(verifyTab)}>To verify</Link>
      </nav>
      {verifyTab ? (
        <Suspense fallback={<CardSkeleton rows={8} />}>
          <ToVerify />
        </Suspense>
      ) : (
        <div className="space-y-4 md:space-y-6">
          <RangePicker preset={f.range.preset} from={f.range.from} to={f.range.to} />
          <Suspense key={fq} fallback={<CardSkeleton rows={8} />}>
            <Register f={f} fq={fq} />
          </Suspense>
        </div>
      )}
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
        {data.pending_count > 0 && (
          <Link href="/admin/payments?tab=verify" className="text-[13px] font-medium text-primary hover:underline">
            {num(data.pending_count)} to verify · {inr0(n(data.pending_total))}
          </Link>
        )}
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
                  <th scope="col" className={cn(thClass, "text-left")}>Receipt</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Mode</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Status</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Reference</th>
                  <th scope="col" className={cn(thClass, "text-left")}>Received by</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Amount</th>
                  <th scope="col" className={cn(thClass, "w-40 text-right")}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((p) => (
                  <tr key={p.id} className="group relative transition-colors duration-150 hover:bg-surface-muted motion-reduce:transition-none">
                    <td className={cn(tdClass, "text-fg-2 tabular-nums whitespace-nowrap")}>{istDateTime(p.received_at)}</td>
                    <td className={tdClass}>
                      <Link href={`/customers/${p.customer_id}`} className="block max-w-64 truncate font-medium after:absolute after:inset-0 focus-visible:outline-none group-has-[:focus-visible]:underline" title={p.shop}>{p.shop}</Link>
                    </td>
                    <td className={cn(tdClass, "text-fg-2 tabular-nums")}>{receiptLabel(p.receipt_no)}</td>
                    <td className={tdClass}><Badge>{MODE_LABEL[p.mode] ?? p.mode}</Badge></td>
                    <td className={tdClass}><span title={p.void_reason ?? undefined}><PaymentStatusBadge status={p.status} /></span></td>
                    <td className={cn(tdClass, "text-fg-2")}><span className="block max-w-48 truncate" title={p.reference ?? undefined}>{p.reference ?? "—"}</span></td>
                    <td className={cn(tdClass, "text-fg-2")}>{p.received_by ?? "—"}</td>
                    <td className={cn(tdClass, "text-right font-medium tabular-nums", p.status !== "cleared" && "text-fg-2", (p.status === "voided" || p.status === "bounced") && "line-through")}>{inr(n(p.amount))}</td>
                    <td className={cn(tdClass, "text-right")}>
                      <RowActions p={p} />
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
                meta={`${istDateTime(p.received_at)} · ${MODE_LABEL[p.mode] ?? p.mode}${p.received_by ? ` · ${p.received_by}` : ""}${p.status !== "cleared" ? ` · ${PAY_LABEL[p.status] ?? p.status}` : ""}`}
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

const PAY_LABEL = Object.fromEntries(Object.entries(PAY_STATUS).map(([k, v]) => [k, v.label]));

function RowActions({ p }: { p: PaymentStatusRow }) {
  if (p.status === "pending_verification") return <VerifyActions id={p.id} cheque={p.mode === "cheque"} />;
  if (p.status !== "cleared") return null;
  return (
    <div className="flex items-center justify-end gap-1">
      {p.mode === "cheque" && <VerifyActions id={p.id} cheque canVerify={false} />}
      <VoidButton id={p.id} />
    </div>
  );
}

async function ToVerify() {
  const rows = await getPendingPayments();
  if (!rows) return <ErrorState>Could not load pending payments. Refresh to try again.</ErrorState>;
  if (rows.length === 0) {
    return <Card><div className="p-4 md:p-5"><EmptyState icon={Wallet} title="Nothing to verify" description="Field collections and cheques awaiting clearance appear here." /></div></Card>;
  }
  const total = rows.reduce((s, p) => s + n(p.amount), 0);
  return (
    <Card>
      <CardHeader title={`${num(rows.length)} to verify`} description={`${inr(total)} not yet credited to customer ledgers`} />
      <ul className="divide-y divide-border">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between md:px-5">
            <div className="min-w-0">
              <Link href={`/customers/${p.customer_id}`} className="block truncate text-sm font-medium hover:underline">{p.shop}</Link>
              <p className="text-xs text-fg-2 tabular-nums">
                {receiptLabel(p.receipt_no)} · {istDateTime(p.received_at)}{p.received_by ? ` · ${p.received_by}` : ""}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-fg-2">
                <Badge>{MODE_LABEL[p.mode] ?? p.mode}</Badge>
                {p.reference && <span className="truncate">{p.reference}</span>}
                {p.cheque_date && <span className="tabular-nums">dated {p.cheque_date}</span>}
              </p>
            </div>
            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <span className="text-sm font-semibold tabular-nums">{inr(n(p.amount))}</span>
              <VerifyActions id={p.id} cheque={p.mode === "cheque"} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
