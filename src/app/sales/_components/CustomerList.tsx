"use client";

import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { ExternalLink, Phone, Plus, Search, Store } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/Page";
import { inr, istDate, shortDate } from "@/lib/format";
import { STATES } from "@/lib/gst";
import type { OverviewCustomer } from "./data";

function CreditBadge({ limit, outstanding }: { limit: number; outstanding: number }) {
  if (limit <= 0) return <Badge tone="neutral">Cash only</Badge>;
  if (outstanding > limit) return <Badge tone="danger">Over limit</Badge>;
  if (outstanding > limit * 0.8) return <Badge tone="warning">Near limit</Badge>;
  return <Badge tone="success">OK</Badge>;
}

const day = (iso: string | null) => (iso ? shortDate(istDate(iso)) : "—");

const iconLink =
  "inline-flex size-9 items-center justify-center rounded-md text-fg-2 transition-colors duration-150 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-primary motion-reduce:transition-none";

export function CustomerList({ customers }: { customers: OverviewCustomer[] }) {
  const [q, setQ] = useState("");
  const term = useDeferredValue(q).trim().toLowerCase();
  const rows = term
    ? customers.filter((c) => [c.shop_name, c.contact_name, c.phone].some((v) => v?.toLowerCase().includes(term)))
    : customers;

  return (
    <>
      <div className="border-b border-border px-4 py-3 md:px-5">
        <label htmlFor="cust-q" className="sr-only">Search my customers</label>
        <div className="relative md:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input id="cust-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Shop, contact or phone" className="pl-9" />
        </div>
      </div>

      {!rows.length ? (
        <div className="p-4">
          <EmptyState icon={Store} title="No matching customers" description="Try a different name or phone number." />
        </div>
      ) : (
        <>
          {/* Mobile: compact rows */}
          <ul className="divide-y divide-border md:hidden">
            {rows.map((c) => (
              <li key={c.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/customers/${c.id}`} className="block truncate font-medium text-fg hover:underline" title={c.shop_name}>
                    {c.shop_name}
                  </Link>
                  <p className="mt-0.5 truncate text-xs text-muted">
                    {c.contact_name ?? "—"} · Last order {day(c.last_order_at)}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums">{inr(c.outstanding)}</span>
                    <CreditBadge limit={c.credit_limit} outstanding={c.outstanding} />
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {c.phone && (
                    <a href={`tel:${c.phone}`} className={`${iconLink} size-11`} aria-label={`Call ${c.shop_name}`}>
                      <Phone className="size-4" aria-hidden="true" />
                    </a>
                  )}
                  <Link href={`/sales/order/new?customer=${c.id}`} className={`${iconLink} size-11 text-primary`} aria-label={`New order for ${c.shop_name}`}>
                    <Plus className="size-5" aria-hidden="true" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop: table */}
          <div className="hidden max-h-[560px] overflow-auto md:block">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-surface text-left text-xs font-medium text-fg-2 shadow-[inset_0_-1px_0_var(--color-border)]">
                <tr>
                  <th scope="col" className="px-5 py-2 font-medium">Shop</th>
                  <th scope="col" className="px-3 py-2 font-medium">Phone</th>
                  <th scope="col" className="hidden px-3 py-2 font-medium xl:table-cell">State</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Credit limit</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Outstanding</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Available</th>
                  <th scope="col" className="hidden px-3 py-2 font-medium lg:table-cell">Last order</th>
                  <th scope="col" className="hidden px-3 py-2 font-medium lg:table-cell">Last payment</th>
                  <th scope="col" className="px-5 py-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((c) => (
                  <tr key={c.id} className="transition-colors duration-150 hover:bg-hover/60 motion-reduce:transition-none">
                    <td className="max-w-[220px] px-5 py-2.5">
                      <span className="block truncate font-medium text-fg" title={c.shop_name}>{c.shop_name}</span>
                      <span className="block truncate text-xs text-muted">{c.contact_name ?? "—"}</span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                      {c.phone ? <a href={`tel:${c.phone}`} className="text-fg-2 hover:text-primary hover:underline">{c.phone}</a> : <span className="text-muted">—</span>}
                    </td>
                    <td className="hidden px-3 py-2.5 text-fg-2 xl:table-cell">{STATES[c.state_code] ?? c.state_code}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-2">{c.credit_limit > 0 ? inr(c.credit_limit) : "—"}</td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums">{inr(c.outstanding)}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <span className="flex items-center justify-end gap-2">
                        {c.credit_limit > 0 && <span className="tabular-nums text-fg-2">{inr(c.credit_limit - c.outstanding)}</span>}
                        <CreditBadge limit={c.credit_limit} outstanding={c.outstanding} />
                      </span>
                    </td>
                    <td className="hidden px-3 py-2.5 whitespace-nowrap text-fg-2 lg:table-cell">{day(c.last_order_at)}</td>
                    <td className="hidden px-3 py-2.5 whitespace-nowrap text-fg-2 lg:table-cell">{day(c.last_payment_at)}</td>
                    <td className="px-5 py-2.5">
                      <span className="flex justify-end gap-1">
                        <Link href={`/sales/order/new?customer=${c.id}`} className={`${iconLink} text-primary`} aria-label={`New order for ${c.shop_name}`} title="New order">
                          <Plus className="size-4" aria-hidden="true" />
                        </Link>
                        <Link href={`/customers/${c.id}`} className={iconLink} aria-label={`Open ${c.shop_name}`} title="Open customer">
                          <ExternalLink className="size-4" aria-hidden="true" />
                        </Link>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
