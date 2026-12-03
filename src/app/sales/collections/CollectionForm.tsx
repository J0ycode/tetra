"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, FormError, Input, Select } from "@/components/ui/Field";
import { recordCollection, type CollectionState } from "./actions";
import { receiptLabel } from "./status";

const MODES = [["cash", "Cash"], ["upi", "UPI"], ["cheque", "Cheque"], ["bank", "Bank transfer"]] as const;

export function CollectionForm({ customers, customerId }: { customers: { id: string; shop_name: string }[]; customerId?: string }) {
  const [clientId, setClientId] = useState(() => crypto.randomUUID());
  const [mode, setMode] = useState("cash");
  const [state, action, pending] = useActionState(async (prev: CollectionState, fd: FormData) => {
    const r = await recordCollection(prev, fd);
    if (r?.ok) {
      setClientId(crypto.randomUUID());
      setMode("cash");
    }
    return r;
  }, null);

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="client_id" value={clientId} />
      <FormError>{state && !state.ok ? state.msg : null}</FormError>
      {state?.ok && (
        <p role="status" aria-live="polite" className="rounded-md bg-surface-muted px-3 py-2 text-sm">
          {state.msg} Receipt <span className="font-semibold tabular-nums">{receiptLabel(state.receipt)}</span>
        </p>
      )}
      <Field label="Customer">
        <Select id="col-customer" name="customer_id" required defaultValue={customerId ?? ""}>
          <option value="" disabled>Select customer</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.shop_name}</option>)}
        </Select>
      </Field>
      <Field label="Amount">
        <Input id="col-amount" name="amount" type="number" min="0.01" step="0.01" required inputMode="decimal" className="tabular-nums" />
      </Field>
      <Field label="Mode">
        <Select id="col-mode" name="mode" value={mode} onChange={(e) => setMode(e.target.value)}>
          {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </Field>
      {mode !== "cash" && (
        <Field label={mode === "cheque" ? "Cheque number" : "Transaction reference"}>
          <Input id="col-ref" name="reference" required maxLength={100} autoComplete="off" />
        </Field>
      )}
      {mode === "cheque" && (
        <Field label="Cheque date">
          <Input id="col-chq-date" name="cheque_date" type="date" required />
        </Field>
      )}
      <Button type="submit" size="lg" loading={pending} disabled={pending} className="w-full">{pending ? "Saving..." : "Record collection"}</Button>
    </form>
  );
}
