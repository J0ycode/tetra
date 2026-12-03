import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft, FileText } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { ErrorState, PageHeader } from "@/components/ui/Page";
import { buttonClass } from "@/components/ui/Button";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { cn } from "@/components/ui/cn";
import { requireRole } from "@/lib/auth";
import { inr, istDateTime } from "@/lib/format";
import { INVOICED_OR_LATER, orderStatusLabel } from "../_shared";
import { OrderBadge } from "../_ui";
import { getBalance, getEvents, getOrder, type OrderDetail } from "../data";
import { ItemsEditor, NextAction } from "./OrderActions";
import { getCreditNotes } from "../../credit-notes/data";

const EDITABLE = ["needs_review", "placed", "confirmed"];

export default async function Page({ params }: PageProps<"/admin/orders/[id]">) {
  const profile = await requireRole("admin");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  let order: OrderDetail | null;
  try {
    order = await getOrder(id);
  } catch {
    return (
      <AppShell profile={profile} title="Order">
        <ErrorState>Could not load order. Refresh to try again.</ErrorState>
      </AppShell>
    );
  }
  if (!order) notFound();
  const invoiced = INVOICED_OR_LATER.includes(order.status);
  const actionItems = order.items.map((i) => ({ id: i.id, sku: i.sku, name: i.name, unit: i.unit, qty: i.qty }));

  return (
    <AppShell profile={profile} title={`Order #${order.order_no}`}>
      <Link href="/admin/orders" className="mb-2 inline-flex min-h-9 items-center gap-1 text-[13px] text-fg-2 hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Orders
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            Order #{order.order_no} <OrderBadge status={order.status} />
          </span>
        }
        description={`${order.customer.shop_name} · by ${order.salesman} · ${istDateTime(order.created_at)} IST`}
        actions={
          invoiced && order.invoice ? (
            <Link href={`/admin/orders/${order.id}/invoice`} className={buttonClass("secondary")} target="_blank">
              <FileText className="size-4" aria-hidden /> Invoice {order.invoice.invoice_no}
            </Link>
          ) : undefined
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title="Next step" />
            <CardBody>
              <NextAction orderId={order.id} status={order.status} grandTotal={order.grand_total} items={actionItems} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Items" description={order.is_interstate ? "Inter-state supply (IGST)" : "Intra-state supply (CGST + SGST)"} />
            <ItemsTable order={order} />
            {EDITABLE.includes(order.status) && (
              <CardBody className="border-t border-border">
                <details>
                  <summary className="cursor-pointer text-[13px] font-medium text-primary">Edit quantities</summary>
                  <div className="mt-3">
                    <ItemsEditor orderId={order.id} items={actionItems} />
                  </div>
                </details>
              </CardBody>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Customer" />
            <CardBody className="space-y-1 text-[13px]">
              <p className="font-medium">{order.customer.shop_name}</p>
              {order.customer.address && <p className="text-fg-2">{order.customer.address}</p>}
              {order.customer.phone && (
                <p><a href={`tel:${order.customer.phone}`} className="text-primary hover:underline">{order.customer.phone}</a></p>
              )}
              <p className="text-fg-2">GSTIN: {order.customer.gstin ?? "Unregistered"}</p>
              <Suspense fallback={<p className="text-fg-2">Loading credit…</p>}>
                <Credit customerId={order.customer.id} />
              </Suspense>
            </CardBody>
          </Card>
          {(order.box_count || order.vehicle_no || order.delivery_note || order.notes) && (
            <Card>
              <CardHeader title="Fulfilment" />
              <CardBody>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[13px]">
                  {order.notes && <><dt className="text-fg-2">Order note</dt><dd>{order.notes}</dd></>}
                  {order.box_count != null && <><dt className="text-fg-2">Boxes</dt><dd>{order.box_count}</dd></>}
                  {order.invoice?.eway_bill_no && <><dt className="text-fg-2">E-way bill</dt><dd>{order.invoice.eway_bill_no}</dd></>}
                  {order.vehicle_no && <><dt className="text-fg-2">Vehicle</dt><dd>{order.vehicle_no}</dd></>}
                  {order.driver_name && <><dt className="text-fg-2">Driver</dt><dd>{order.driver_name}</dd></>}
                  {order.delivery_note && <><dt className="text-fg-2">Delivery note</dt><dd>{order.delivery_note}</dd></>}
                </dl>
              </CardBody>
            </Card>
          )}
          {invoiced && (
            <Suspense fallback={null}>
              <CreditNotes orderId={order.id} />
            </Suspense>
          )}
          <Card>
            <CardHeader title="Timeline" />
            <CardBody>
              <Suspense fallback={<CardSkeleton rows={3} />}>
                <Timeline orderId={order.id} createdAt={order.created_at} salesman={order.salesman} />
              </Suspense>
            </CardBody>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}

function ItemsTable({ order }: { order: OrderDetail }) {
  const inter = order.is_interstate;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <caption className="sr-only">Order items</caption>
        <thead className="text-xs text-fg-2">
          <tr className="border-y border-border">
            <th scope="col" className="h-9 px-3 text-left font-medium">Item</th>
            <th scope="col" className="hidden px-3 text-left font-medium sm:table-cell">HSN</th>
            <th scope="col" className="px-3 text-right font-medium">Qty</th>
            <th scope="col" className="hidden px-3 text-right font-medium sm:table-cell">Rate</th>
            <th scope="col" className="px-3 text-right font-medium">Taxable</th>
            <th scope="col" className="hidden px-3 text-right font-medium md:table-cell">GST</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((i) => (
            <tr key={i.id} className="border-b border-border">
              <td className="px-3 py-2">
                <span className="block font-medium">{i.name}</span>
                <span className="text-xs text-fg-2">{i.sku}</span>
                {i.returned_qty > 0 && <span className="ml-2 text-xs text-[#A82C00]">{i.returned_qty} returned</span>}
              </td>
              <td className="hidden px-3 tabular-nums sm:table-cell">{i.hsn}</td>
              <td className="px-3 text-right tabular-nums">{i.qty} <span className="text-fg-2">{i.unit}</span></td>
              <td className="hidden px-3 text-right tabular-nums sm:table-cell">{inr(i.rate)}</td>
              <td className="px-3 text-right tabular-nums">{inr(i.taxable)}</td>
              <td className="hidden px-3 text-right tabular-nums md:table-cell">
                {i.gst_rate}% · {inr(inter ? i.igst : i.cgst + i.sgst)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto grid max-w-xs grid-cols-2 gap-y-1 px-3 py-3 text-[13px]">
        <dt className="text-fg-2">Taxable value</dt><dd className="text-right tabular-nums">{inr(order.taxable_total)}</dd>
        {inter ? (
          <><dt className="text-fg-2">IGST</dt><dd className="text-right tabular-nums">{inr(order.igst_total)}</dd></>
        ) : (
          <>
            <dt className="text-fg-2">CGST</dt><dd className="text-right tabular-nums">{inr(order.cgst_total)}</dd>
            <dt className="text-fg-2">SGST</dt><dd className="text-right tabular-nums">{inr(order.sgst_total)}</dd>
          </>
        )}
        <dt className="text-fg-2">Round off</dt><dd className="text-right tabular-nums">{inr(order.round_off)}</dd>
        <dt className="font-semibold">Grand total</dt><dd className="text-right font-semibold tabular-nums">{inr(order.grand_total)}</dd>
      </dl>
    </div>
  );
}

async function Credit({ customerId }: { customerId: string }) {
  const b = await getBalance(customerId);
  if (!b) return <p className="text-fg-2">Credit info unavailable.</p>;
  return (
    <dl className="mt-2 grid grid-cols-2 gap-y-1 border-t border-border pt-2">
      <dt className="text-fg-2">Credit limit</dt><dd className="text-right tabular-nums">{inr(b.credit_limit)}</dd>
      <dt className="text-fg-2">Outstanding</dt><dd className="text-right tabular-nums">{inr(b.outstanding)}</dd>
      <dt className="text-fg-2">Available</dt>
      <dd className={cn("text-right font-medium tabular-nums", b.credit_limit > 0 && b.available_credit < 0 && "text-[#B3093C]")}>{inr(b.available_credit)}</dd>
    </dl>
  );
}

async function Timeline({ orderId, createdAt, salesman }: { orderId: string; createdAt: string; salesman: string }) {
  let events;
  try {
    events = await getEvents(orderId);
  } catch {
    return <p className="text-[13px] text-fg-2">Could not load timeline.</p>;
  }
  return (
    <ol className="space-y-3 border-l border-border pl-4 text-[13px]">
      <li className="relative">
        <span aria-hidden className="absolute top-1.5 -left-[21px] size-2.5 rounded-full bg-[#A3ACBA]" />
        <p className="font-medium">Order placed</p>
        <p className="text-xs text-fg-2">{istDateTime(createdAt)} · {salesman}</p>
      </li>
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span aria-hidden className="absolute top-1.5 -left-[21px] size-2.5 rounded-full bg-primary" />
          <p className="font-medium">{e.from_status === e.to_status ? "Edited" : orderStatusLabel(e.to_status)}</p>
          {e.note && <p className="text-fg-2">{e.note}</p>}
          <p className="text-xs text-fg-2">{istDateTime(e.created_at)}{e.by ? ` · ${e.by}` : ""}</p>
        </li>
      ))}
    </ol>
  );
}

async function CreditNotes({ orderId }: { orderId: string }) {
  const notes = await getCreditNotes(orderId);
  if (notes.length === 0) return null;
  return (
    <Card>
      <CardHeader title="Credit notes" />
      <CardBody>
        <ul className="space-y-1 text-[13px]">
          {notes.map((cn) => (
            <li key={cn.id} className="flex items-center justify-between gap-2">
              <Link href={`/admin/credit-notes/${cn.id}`} className="text-primary hover:underline" target="_blank">
                {cn.credit_note_no}
              </Link>
              <span className="tabular-nums">{inr(cn.total)}</span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
