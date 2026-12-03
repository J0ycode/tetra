"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Field, FormError, Input } from "@/components/ui/Field";
import { cn } from "@/components/ui/cn";
import { age, inr, istDateTime } from "@/lib/format";
import { ageTone, type BulkAction } from "./_shared";
import { OrderBadge } from "./_ui";
import { confirmOrders, dispatchOrders, startPacking, type ActionResult } from "./actions";
import type { BoardRow } from "./data";

const AGE_CLASS = { ok: "text-fg-2", warn: "text-[#A82C00] font-medium", late: "text-[#B3093C] font-semibold" } as const;

export function Board({ rows, bulk, now }: { rows: BoardRow[]; bulk: BulkAction[]; now: number }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<ActionResult | null>(null);
  const [dispatching, setDispatching] = useState(false);
  const [pending, start] = useTransition();

  // Drop selections for rows that left this tab after a refresh.
  const selected = rows.filter((r) => picked.has(r.id)).map((r) => r.id);
  const all = selected.length === rows.length;

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const run = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (!r.error) {
        setPicked(new Set());
        setDispatching(false);
        router.refresh();
      }
    });

  const onDispatch = (form: FormData) =>
    run(() => dispatchOrders(selected, String(form.get("vehicle") ?? ""), String(form.get("driver") ?? "")));

  return (
    <div>
      {bulk.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <span className="text-[13px] text-fg-2">{selected.length ? `${selected.length} selected` : "Select orders for bulk actions"}</span>
          {bulk.includes("confirm") && (
            <Button size="sm" disabled={!selected.length || pending} loading={pending} onClick={() => run(() => confirmOrders(selected))}>
              Confirm
            </Button>
          )}
          {bulk.includes("start_packing") && (
            <Button size="sm" disabled={!selected.length || pending} loading={pending} onClick={() => run(() => startPacking(selected))}>
              Start packing
            </Button>
          )}
          {bulk.includes("dispatch") && (
            <Button size="sm" disabled={!selected.length || pending} onClick={() => setDispatching((v) => !v)} aria-expanded={dispatching}>
              Dispatch…
            </Button>
          )}
          {bulk.includes("pick_list") && (
            <PrintLink href="/admin/orders/pick-list" ids={selected}>Print pick list</PrintLink>
          )}
          {bulk.includes("run_sheet") && (
            <PrintLink href="/admin/orders/run-sheet" ids={selected}>Run sheet</PrintLink>
          )}
        </div>
      )}

      {dispatching && selected.length > 0 && (
        <form action={onDispatch} className="flex flex-wrap items-end gap-3 border-b border-border bg-surface-muted px-3 py-3">
          <Field label="Vehicle no.">
            <Input name="vehicle" required maxLength={15} placeholder="KL07AB1234" autoComplete="off" />
          </Field>
          <Field label="Driver">
            <Input name="driver" required maxLength={80} autoComplete="off" />
          </Field>
          <Button type="submit" loading={pending} disabled={pending}>
            Dispatch {selected.length} order(s)
          </Button>
        </form>
      )}

      <div aria-live="polite" className="px-3 empty:hidden">
        {result?.error ? (
          <div className="py-2"><FormError>{result.error}</FormError></div>
        ) : result?.message ? (
          <p className="py-2 text-[13px] text-[#05690D]">{result.message}</p>
        ) : null}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <caption className="sr-only">Orders</caption>
          <thead className="text-xs text-fg-2">
            <tr className="border-b border-border">
              <th scope="col" className="w-10 px-3">
                <input
                  type="checkbox"
                  aria-label="Select all orders"
                  className="size-4 align-middle"
                  checked={all}
                  onChange={() => setPicked(all ? new Set() : new Set(rows.map((r) => r.id)))}
                />
              </th>
              <th scope="col" className="h-9 px-3 text-left font-medium">Order</th>
              <th scope="col" className="px-3 text-left font-medium">Time</th>
              <th scope="col" className="px-3 text-left font-medium">Shop</th>
              <th scope="col" className="hidden px-3 text-left font-medium lg:table-cell">Salesman</th>
              <th scope="col" className="hidden px-3 text-right font-medium sm:table-cell">Items</th>
              <th scope="col" className="px-3 text-right font-medium">Total</th>
              <th scope="col" className="px-3 text-left font-medium">Status</th>
              <th scope="col" className="px-3 text-right font-medium">Age</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const on = picked.has(r.id);
              return (
                <tr key={r.id} className={cn("border-b border-border last:border-0 hover:bg-hover", on && "bg-[#E4E2FF]/40 dark:bg-[#635BFF]/10")}>
                  <td className="px-3">
                    <input type="checkbox" className="size-4 align-middle" aria-label={`Select order ${r.order_no}`} checked={on} onChange={() => toggle(r.id)} />
                  </td>
                  <td className="h-11 px-3">
                    <Link href={`/admin/orders/${r.id}`} className="font-medium text-primary tabular-nums hover:underline">
                      #{r.order_no}
                    </Link>
                  </td>
                  <td className="px-3 whitespace-nowrap text-fg-2">
                    <time dateTime={r.created_at} title={`${istDateTime(r.created_at)} IST`}>{age(r.created_at, now)} ago</time>
                  </td>
                  <td className="max-w-48 truncate px-3 font-medium">{r.shop}</td>
                  <td className="hidden px-3 text-fg-2 lg:table-cell">{r.salesman}</td>
                  <td className="hidden px-3 text-right tabular-nums sm:table-cell">{r.items}</td>
                  <td className="px-3 text-right tabular-nums">{inr(r.grand_total)}</td>
                  <td className="px-3"><OrderBadge status={r.status} /></td>
                  <td className={cn("px-3 text-right tabular-nums", AGE_CLASS[ageTone(r.created_at, now)])}>{age(r.created_at, now)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PrintLink({ href, ids, children }: { href: string; ids: string[]; children: string }) {
  if (!ids.length) {
    return (
      <Button size="sm" variant="secondary" disabled>
        {children}
      </Button>
    );
  }
  return (
    <Link href={`${href}?ids=${ids.join(",")}`} target="_blank" className="inline-flex min-h-9 items-center rounded-md border border-border bg-surface px-2.5 text-[13px] font-medium hover:bg-surface-muted md:min-h-7">
      {children}
    </Link>
  );
}
