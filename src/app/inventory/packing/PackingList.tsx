"use client";

import { useState, useTransition } from "react";
import { Printer } from "lucide-react";
import { markPacked, startPackingOne } from "@/app/admin/orders/actions";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { FormError, Input } from "@/components/ui/Field";
import { num } from "@/lib/format";
import type { PackingOrder } from "../_lib/data";

function OrderCard({ order }: { order: PackingOrder }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [boxes, setBoxes] = useState("1");
  const [picked, setPicked] = useState<Record<string, string>>(() => Object.fromEntries(order.items.map((i) => [i.item_id, String(i.qty)])));

  const run = (fn: () => Promise<{ error: string | null }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.error) setError(r.error);
    });

  const packing = order.status === "packing";

  return (
    <Card className="break-inside-avoid print:border-black">
      <CardHeader
        title={`#${order.order_no} · ${order.shop_name}`}
        description={`${order.items.length} item${order.items.length === 1 ? "" : "s"} · ${num(order.items.reduce((s, i) => s + i.qty, 0))} units`}
        actions={<Badge tone={packing ? "info" : "neutral"}>{packing ? "Packing" : "Confirmed"}</Badge>}
      />
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            <th className="px-4 py-2 text-left text-xs font-medium text-fg-2 md:px-5">Item</th>
            <th className="px-4 py-2 text-right text-xs font-medium text-fg-2 md:px-5">Qty</th>
            {packing && <th className="px-4 py-2 text-right text-xs font-medium text-fg-2 md:px-5 print:hidden">Picked</th>}
            <th className="hidden w-16 px-4 py-2 text-center text-xs font-medium print:table-cell">✓</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {order.items.map((i) => (
            <tr key={i.item_id}>
              <td className="px-4 py-2.5 md:px-5">
                <span className="block text-fg">{i.name}</span>
                <span className="text-xs text-muted">{i.sku}</span>
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums md:px-5">
                {num(i.qty)} {i.unit}
              </td>
              {packing && (
                <td className="px-4 py-2.5 text-right md:px-5 print:hidden">
                  <Input
                    aria-label={`Picked quantity for ${i.name}`}
                    type="number"
                    min={0}
                    max={i.qty}
                    inputMode="numeric"
                    value={picked[i.item_id] ?? ""}
                    onChange={(e) => setPicked((p) => ({ ...p, [i.item_id]: e.target.value }))}
                    className="ml-auto w-20 text-right tabular-nums"
                  />
                </td>
              )}
              <td className="hidden border-l border-border print:table-cell" />
            </tr>
          ))}
        </tbody>
      </table>
      <CardBody className="space-y-3 border-t border-border print:hidden">
        <FormError>{error}</FormError>
        {packing ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium text-fg">
              Boxes
              <Input type="number" min={1} max={1000} inputMode="numeric" value={boxes} onChange={(e) => setBoxes(e.target.value)} className="mt-1 w-24 tabular-nums" />
            </label>
            <Button
              loading={pending}
              onClick={() =>
                run(() =>
                  markPacked(
                    order.id,
                    order.items.map((i) => ({ item_id: i.item_id, picked_qty: Number(picked[i.item_id] ?? i.qty) })),
                    Number(boxes),
                  ),
                )
              }
            >
              Mark packed
            </Button>
          </div>
        ) : (
          <Button loading={pending} onClick={() => run(() => startPackingOne(order.id))}>
            Start packing
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

export function PackingList({ orders }: { orders: PackingOrder[] }) {
  return (
    <div className="space-y-4">
      <div className="flex justify-end print:hidden">
        <Button variant="secondary" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Print pick list
        </Button>
      </div>
      {orders.map((o) => (
        <OrderCard key={o.id} order={o} />
      ))}
    </div>
  );
}
