import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AlertTriangle, Check, CheckCircle2, ChevronLeft, Share2, XCircle } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { StatusBadge, statusLabel } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { ErrorState, PageHeader } from "@/components/ui/Page";
import { requireRole } from "@/lib/auth";
import { inr } from "@/lib/gst";
import { one } from "@/lib/util";
import { createClient } from "@/lib/supabase/server";
import { CancelButton, ClearCart } from "./OrderActions";

const ADMIN_CANCELLABLE = ["draft", "placed", "needs_review", "confirmed", "packing", "packed", "invoiced"];

export default async function Page({ params, searchParams }: PageProps<"/sales/orders/[id]">) {
  const profile = await requireRole("salesman", "admin");
  const { id } = await params;
  const { placed } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data: order, error } = await supabase
    .from("orders")
    .select(
      "id, order_no, client_id, status, is_interstate, taxable_total, cgst_total, sgst_total, igst_total, round_off, grand_total, notes, created_at, salesman_id, customer_id, customers(shop_name, phone), order_items(id, qty, rate, gst_rate, hsn, taxable, cgst, sgst, igst, products(name, unit))",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return (
      <AppShell profile={profile} title="Order">
        <ErrorState>Could not load order.</ErrorState>
      </AppShell>
    );
  }
  if (!order) notFound();

  const customer = one(order.customers as { shop_name: string; phone: string | null } | { shop_name: string; phone: string | null }[] | null);
  const items = (order.order_items ?? []).map((i) => ({
    ...i,
    product: one(i.products as { name: string; unit: string } | { name: string; unit: string }[] | null),
  }));
  const canCancel =
    profile.role === "admin"
      ? ADMIN_CANCELLABLE.includes(order.status)
      : order.salesman_id === profile.id && ["placed", "needs_review"].includes(order.status);

  const summary = [
    `Order #${order.order_no} - ${customer?.shop_name ?? ""}`,
    ...items.map((i) => `${i.product?.name ?? "Item"} x ${i.qty} = ${inr(Number(i.taxable))}`),
    `Taxable: ${inr(Number(order.taxable_total))}`,
    order.is_interstate
      ? `IGST: ${inr(Number(order.igst_total))}`
      : `CGST: ${inr(Number(order.cgst_total))}, SGST: ${inr(Number(order.sgst_total))}`,
    `Total: ${inr(Number(order.grand_total))}`,
  ].join("\n");
  const phone = (customer?.phone ?? "").replace(/\D/g, "");
  const waPhone = phone.length === 10 ? `91${phone}` : phone;
  const waHref = `https://wa.me/${waPhone}?text=${encodeURIComponent(summary)}`;

  type Item = (typeof items)[number];
  const columns: Column<Item>[] = [
    { key: "item", header: "Item", hideOnMobile: true, cell: (i) => <span className="font-medium">{i.product?.name ?? "-"}</span> },
    { key: "hsn", header: "HSN", cell: (i) => <span className="tabular-nums">{i.hsn}</span> },
    { key: "qty", header: "Qty", align: "right", cell: (i) => <>{i.qty} <span className="text-muted">{i.product?.unit}</span></> },
    { key: "rate", header: "Rate", align: "right", cell: (i) => inr(Number(i.rate)) },
    { key: "gst", header: "GST %", align: "right", cell: (i) => `${Number(i.gst_rate)}%` },
    { key: "taxable", header: "Taxable", align: "right", cell: (i) => <span className="font-medium">{inr(Number(i.taxable))}</span> },
  ];

  return (
    <AppShell profile={profile} title={`Order #${order.order_no}`}>
      {placed === "1" && <ClearCart customerId={order.customer_id} clientId={order.client_id} />}
      <Link href="/sales/orders" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-fg md:min-h-0">
        <ChevronLeft className="size-4" aria-hidden="true" />
        All orders
      </Link>
      {placed === "1" && order.status === "needs_review" && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <AlertTriangle className="size-4" aria-hidden="true" />
          Order sent. Status: Needs review. An admin must approve it (credit or stock) before it is confirmed.
        </p>
      )}
      {placed === "1" && order.status !== "needs_review" && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300">
          <CheckCircle2 className="size-4" aria-hidden="true" />
          Order placed. Status: {statusLabel(order.status)}.
        </p>
      )}
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">Order #{order.order_no}</span>
            <StatusBadge status={order.status} />
          </span>
        }
        description={
          <>
            {customer?.shop_name} · <span className="tabular-nums">{new Date(order.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Status" />
            <CardBody>
              <Timeline status={order.status} />
            </CardBody>
          </Card>

          <section aria-labelledby="items-h" className="space-y-3">
            <h2 id="items-h" className="text-base font-semibold">Items</h2>
            <DataTable
              caption="Order items"
              rows={items}
              columns={columns}
              rowKey={(i) => String(i.id)}
              mobileTitle={(i) => <p className="font-medium">{i.product?.name ?? "-"}</p>}
            />
          </section>

          {order.notes && (
            <Card>
              <CardHeader title="Notes" />
              <CardBody>
                <p className="text-sm whitespace-pre-line">{order.notes}</p>
              </CardBody>
            </Card>
          )}
        </div>

        <div className="space-y-6 lg:sticky lg:top-6 lg:self-start">
          <Card>
            <CardHeader title="GST breakup" description={order.is_interstate ? "Interstate (IGST)" : "Intrastate (CGST + SGST)"} />
            <CardBody>
              <dl className="space-y-2 text-sm tabular-nums">
                <Row label="Taxable" value={inr(Number(order.taxable_total))} />
                {order.is_interstate ? (
                  <Row label="IGST" value={inr(Number(order.igst_total))} />
                ) : (
                  <>
                    <Row label="CGST" value={inr(Number(order.cgst_total))} />
                    <Row label="SGST" value={inr(Number(order.sgst_total))} />
                  </>
                )}
                <Row label="Round off" value={inr(Number(order.round_off))} />
                <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
                  <dt>Grand total</dt>
                  <dd>{inr(Number(order.grand_total))}</dd>
                </div>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Actions" />
            <CardBody className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:flex-col">
              <a href={waHref} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "md", "w-full sm:w-auto lg:w-full")}>
                <Share2 className="size-4" aria-hidden="true" />
                Share on WhatsApp
                <span className="sr-only">(opens in new tab)</span>
              </a>
              {canCancel && <CancelButton orderId={order.id} />}
            </CardBody>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const FLOW = ["placed", "confirmed", "packing", "packed", "invoiced", "dispatched", "delivered"];

function Timeline({ status }: { status: string }) {
  if (status === "cancelled") {
    return (
      <p className="flex items-center gap-2 text-sm font-medium text-danger">
        <XCircle className="size-4" aria-hidden="true" />
        This order was cancelled.
      </p>
    );
  }
  const current = status === "needs_review" || status === "draft" ? 0 : FLOW.indexOf(status);
  return (
    <ol className="grid gap-3 sm:grid-cols-7 sm:gap-1">
      {FLOW.map((s, idx) => {
        const done = idx < current;
        const on = idx === current;
        const dot = done
          ? "border-primary bg-primary text-primary-fg"
          : on
            ? "border-primary bg-surface"
            : "border-border bg-surface";
        return (
          <li key={s} aria-current={on ? "step" : undefined} className="flex items-center gap-3 sm:flex-col sm:items-start sm:gap-2">
            <span className="flex items-center gap-1 sm:w-full">
              <span className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${dot}`}>
                {done && <Check className="size-3.5" aria-hidden="true" />}
              </span>
              {idx < FLOW.length - 1 && <span className={`hidden h-0.5 flex-1 sm:block ${done ? "bg-primary" : "bg-border"}`} aria-hidden="true" />}
            </span>
            <span className={on ? "text-sm font-semibold text-fg sm:text-xs" : done ? "text-sm text-fg sm:text-xs" : "text-sm text-muted sm:text-xs"}>
              {statusLabel(s)}
              {on && status === "needs_review" && <span className="ml-1 text-warning">(needs review)</span>}
              <span className="sr-only">{done ? " (done)" : on ? " (current)" : ""}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
