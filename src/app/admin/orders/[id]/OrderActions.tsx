"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Field, FormError, Input, Textarea } from "@/components/ui/Field";
import { inr } from "@/lib/format";
import { ADMIN_CANCELLABLE, EWAY_THRESHOLD, type OrderStatus } from "../_shared";
import {
  cancelOrder, confirmOne, createInvoice, dispatchOne, markDelivered, markPacked, reviewOrder, startPackingOne, updateItems,
  type ActionResult,
} from "../actions";

export type ActionItem = { id: string; sku: string; name: string; unit: string; qty: number };
type Props = { orderId: string; status: OrderStatus; grandTotal: number; items: ActionItem[] };

function useAction() {
  const router = useRouter();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (!r.error) router.refresh();
    });
  return { result, pending, run };
}

function Feedback({ result }: { result: ActionResult | null }) {
  return (
    <div aria-live="polite">
      {result?.error ? <FormError>{result.error}</FormError> : result?.message ? <p className="text-[13px] text-[#05690D]">{result.message}</p> : null}
    </div>
  );
}

const intOf = (v: FormDataEntryValue | null) => Math.trunc(Number(v ?? 0));

export function NextAction({ orderId, status, grandTotal, items }: Props) {
  const { result, pending, run } = useAction();
  const [outcome, setOutcome] = useState<"delivered" | "partial" | "failed">("delivered");

  const submit = (fn: (f: FormData) => Promise<ActionResult>) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => fn(f));
  };

  let body: ReactNode = null;
  switch (status) {
    case "needs_review":
      body = (
        <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
          <p className="text-[13px] text-fg-2">Approving reserves stock. Lines short on stock are reduced to what is available.</p>
          <Field label="Note" hint="Required to reject; sent to the salesman.">
            <Textarea name="note" id="review-note" rows={2} maxLength={500} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={pending}
              loading={pending}
              onClick={(e) => {
                const note = (e.currentTarget.form?.elements.namedItem("note") as HTMLTextAreaElement | null)?.value ?? "";
                run(() => reviewOrder(orderId, "approve", note));
              }}
            >
              Approve
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              onClick={(e) => {
                const note = (e.currentTarget.form?.elements.namedItem("note") as HTMLTextAreaElement | null)?.value ?? "";
                run(() => reviewOrder(orderId, "reject", note));
              }}
            >
              Reject
            </Button>
          </div>
        </form>
      );
      break;
    case "placed":
      body = <Button disabled={pending} loading={pending} onClick={() => run(() => confirmOne(orderId))}>Confirm order</Button>;
      break;
    case "confirmed":
      body = <Button disabled={pending} loading={pending} onClick={() => run(() => startPackingOne(orderId))}>Start packing</Button>;
      break;
    case "packing":
      body = (
        <form
          className="space-y-3"
          onSubmit={submit((f) =>
            markPacked(orderId, items.map((i) => ({ item_id: i.id, picked_qty: intOf(f.get(`pick-${i.id}`)) })), intOf(f.get("boxes"))),
          )}
        >
          <p className="text-[13px] text-fg-2">Enter the quantity actually picked. Short picks release stock and reduce the order total.</p>
          <ul className="divide-y divide-border rounded-md border border-border">
            {items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <label htmlFor={`pick-${i.id}`} className="min-w-0 text-[13px]">
                  <span className="block truncate font-medium">{i.name}</span>
                  <span className="text-fg-2">{i.sku} · ordered {i.qty} {i.unit}</span>
                </label>
                <Input id={`pick-${i.id}`} name={`pick-${i.id}`} type="number" inputMode="numeric" min={0} max={i.qty} defaultValue={i.qty} required className="w-20 text-right" />
              </li>
            ))}
          </ul>
          <Field label="Box count">
            <Input name="boxes" type="number" inputMode="numeric" min={1} max={1000} required className="w-24" />
          </Field>
          <Button type="submit" disabled={pending} loading={pending}>Mark packed</Button>
        </form>
      );
      break;
    case "packed":
      body = (
        <form className="space-y-3" onSubmit={submit((f) => createInvoice(orderId, String(f.get("eway") ?? "")))}>
          {grandTotal > EWAY_THRESHOLD ? (
            <Field label="E-way bill no." hint={`Required: consignment value ${inr(grandTotal)} is above ₹50,000.`}>
              <Input name="eway" required inputMode="numeric" pattern="\d{12}" maxLength={12} autoComplete="off" />
            </Field>
          ) : (
            <p className="text-[13px] text-fg-2">Issues a gapless GST invoice number, deducts stock and posts the ledger debit. This cannot be undone.</p>
          )}
          <Button type="submit" disabled={pending} loading={pending}>Create invoice</Button>
        </form>
      );
      break;
    case "invoiced":
    case "delivery_failed":
      body = (
        <form className="space-y-3" onSubmit={submit((f) => dispatchOne(orderId, String(f.get("vehicle") ?? ""), String(f.get("driver") ?? "")))}>
          {status === "delivery_failed" && <p className="text-[13px] text-fg-2">Re-dispatch takes the goods out of stock again and re-posts the invoice debit.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vehicle no."><Input name="vehicle" required maxLength={15} autoComplete="off" placeholder="KL07AB1234" /></Field>
            <Field label="Driver"><Input name="driver" required maxLength={80} autoComplete="off" /></Field>
          </div>
          <Button type="submit" disabled={pending} loading={pending}>{status === "invoiced" ? "Dispatch" : "Re-dispatch"}</Button>
        </form>
      );
      break;
    case "dispatched":
      body = (
        <form
          className="space-y-3"
          onSubmit={submit((f) =>
            markDelivered(
              orderId,
              outcome,
              String(f.get("note") ?? ""),
              outcome === "partial"
                ? items.map((i) => ({ item_id: i.id, qty: intOf(f.get(`ret-${i.id}`)) })).filter((r) => r.qty > 0)
                : [],
            ),
          )}
        >
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Outcome</legend>
            <div className="flex flex-wrap gap-3 text-[13px]">
              {([["delivered", "Delivered"], ["partial", "Partial (some returned)"], ["failed", "Failed"]] as const).map(([v, l]) => (
                <label key={v} className="inline-flex min-h-9 items-center gap-1.5">
                  <input type="radio" name="outcome" value={v} checked={outcome === v} onChange={() => setOutcome(v)} className="size-4" />
                  {l}
                </label>
              ))}
            </div>
          </fieldset>
          {outcome === "partial" && (
            <ul className="divide-y divide-border rounded-md border border-border">
              {items.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <label htmlFor={`ret-${i.id}`} className="min-w-0 text-[13px]">
                    <span className="block truncate font-medium">{i.name}</span>
                    <span className="text-fg-2">Returned of {i.qty} {i.unit}</span>
                  </label>
                  <Input id={`ret-${i.id}`} name={`ret-${i.id}`} type="number" inputMode="numeric" min={0} max={i.qty} defaultValue={0} className="w-20 text-right" />
                </li>
              ))}
            </ul>
          )}
          <Field label={outcome === "delivered" ? "Note (optional)" : "Reason"}>
            <Textarea name="note" rows={2} maxLength={500} required={outcome !== "delivered"} />
          </Field>
          {outcome !== "delivered" && (
            <p className="text-[13px] text-fg-2">
              {outcome === "failed" ? "All goods go back to stock and a full credit note is posted." : "Returned goods go back to stock and a credit note is posted for their value incl. GST."}
            </p>
          )}
          <Button type="submit" disabled={pending} loading={pending}>Record delivery</Button>
        </form>
      );
      break;
    default:
      body = <p className="text-[13px] text-fg-2">No further action for this order.</p>;
  }

  return (
    <div className="space-y-3">
      {body}
      <Feedback result={result} />
      {ADMIN_CANCELLABLE.includes(status) && <CancelOrder orderId={orderId} />}
    </div>
  );
}

function CancelOrder({ orderId }: { orderId: string }) {
  const { result, pending, run } = useAction();
  const [ask, setAsk] = useState(false);
  return (
    <div className="border-t border-border pt-3">
      {ask ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px]">Cancel this order and release its stock?</span>
          <Button variant="danger" size="sm" disabled={pending} loading={pending} onClick={() => run(() => cancelOrder(orderId))}>Yes, cancel</Button>
          <Button variant="ghost" size="sm" onClick={() => setAsk(false)}>Keep</Button>
        </div>
      ) : (
        <Button variant="ghost" size="sm" onClick={() => setAsk(true)}>Cancel order</Button>
      )}
      <Feedback result={result} />
    </div>
  );
}

/** Qty editor for needs_review / placed / confirmed orders; 0 removes a line. */
export function ItemsEditor({ orderId, items }: { orderId: string; items: ActionItem[] }) {
  const { result, pending, run } = useAction();
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const changes = items
      .map((i) => ({ item_id: i.id, qty: intOf(f.get(`qty-${i.id}`)) }))
      .filter((c) => c.qty !== items.find((i) => i.id === c.item_id)?.qty);
    if (!changes.length) return;
    run(() => updateItems(orderId, changes));
  };
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <ul className="divide-y divide-border rounded-md border border-border">
        {items.map((i) => (
          <li key={`${i.id}-${i.qty}`} className="flex items-center justify-between gap-3 px-3 py-2">
            <label htmlFor={`qty-${i.id}`} className="min-w-0 text-[13px]">
              <span className="block truncate font-medium">{i.name}</span>
              <span className="text-fg-2">{i.sku} · {i.unit}</span>
            </label>
            <Input id={`qty-${i.id}`} name={`qty-${i.id}`} type="number" inputMode="numeric" min={0} max={100000} defaultValue={i.qty} required className="w-24 text-right" />
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending} loading={pending}>Save quantities</Button>
        <span className="text-xs text-fg-2">Set 0 to remove a line.</span>
      </div>
      <Feedback result={result} />
    </form>
  );
}
