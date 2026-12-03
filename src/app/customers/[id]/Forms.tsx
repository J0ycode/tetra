"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/Field";
import { STATES } from "@/lib/gst";
import { addLedgerEntry, recordPayment, saveCustomer } from "../actions";

export type CustomerValues = {
  id: string;
  shop_name: string;
  contact_name: string | null;
  phone: string | null;
  gstin: string | null;
  state_code: string;
  address: string | null;
  salesman_id: string | null;
  credit_limit: number;
  credit_days: number;
  active: boolean;
};

const stateOptions = Object.entries(STATES).sort(([a], [b]) => a.localeCompare(b));

export function CustomerForm({
  customer,
  isAdmin,
  salesmen,
}: {
  customer: CustomerValues | null;
  isAdmin: boolean;
  salesmen: { id: string; full_name: string }[];
}) {
  const [error, action, pending] = useActionState(saveCustomer.bind(null, customer?.id ?? null), null);
  const c = customer;

  return (
    <form action={action} className="space-y-4">
      <FormError>{error}</FormError>
      <Field label="Shop name">
        <Input id="shop_name" name="shop_name" required maxLength={200} defaultValue={c?.shop_name} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Contact name">
          <Input id="contact_name" name="contact_name" maxLength={120} defaultValue={c?.contact_name ?? ""} />
        </Field>
        <Field label="Phone">
          <Input id="phone" name="phone" type="tel" defaultValue={c?.phone ?? ""} className="tabular-nums" />
        </Field>
        <Field label="State">
          <Select id="state_code" name="state_code" required defaultValue={c?.state_code ?? ""}>
            <option value="" disabled>Select state</option>
            {stateOptions.map(([code, name]) => <option key={code} value={code}>{code} - {name}</option>)}
          </Select>
        </Field>
        <Field label="GSTIN (optional)">
          <Input id="gstin" name="gstin" maxLength={15} defaultValue={c?.gstin ?? ""} className="uppercase tabular-nums" />
        </Field>
      </div>
      <Field label="Address">
        <Textarea id="address" name="address" maxLength={500} rows={2} defaultValue={c?.address ?? ""} />
      </Field>
      {isAdmin && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Credit limit">
            <Input id="credit_limit" name="credit_limit" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={c?.credit_limit ?? 0} className="tabular-nums" />
          </Field>
          <Field label="Credit days">
            <Input id="credit_days" name="credit_days" type="number" min="0" max="365" step="1" inputMode="numeric" defaultValue={c?.credit_days ?? 0} className="tabular-nums" />
          </Field>
          <Field label="Salesman">
            <Select id="salesman_id" name="salesman_id" defaultValue={c?.salesman_id ?? ""}>
              <option value="">Unassigned</option>
              {salesmen.map((s) => <option key={s.id} value={s.id}>{s.full_name || s.id}</option>)}
            </Select>
          </Field>
          <label className="flex min-h-11 items-center gap-3 self-end text-sm font-medium">
            <input type="checkbox" name="active" defaultChecked={c?.active ?? true} className="size-4 accent-indigo-600" /> Active
          </label>
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" loading={pending}>{pending ? "Saving..." : "Save"}</Button>
      </div>
    </form>
  );
}

function Status({ msg }: { msg: string | null }) {
  return (
    <p role="status" aria-live="polite" className={msg ? "rounded-md bg-surface-muted px-3 py-2 text-sm" : "sr-only"}>
      {msg}
    </p>
  );
}

export function PaymentForm({ customerId }: { customerId: string }) {
  const [msg, action, pending] = useActionState(recordPayment.bind(null, customerId), null);
  return (
    <form action={action} className="space-y-4">
      <Status msg={msg} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <Field label="Amount">
          <Input id="pay-amount" name="amount" type="number" min="0.01" step="0.01" required inputMode="decimal" className="tabular-nums" />
        </Field>
        <Field label="Mode">
          <Select id="pay-mode" name="mode" defaultValue="cash">
            {["cash", "upi", "bank", "cheque", "other"].map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
          </Select>
        </Field>
        <Field label="Reference" className="sm:col-span-2 lg:col-span-1">
          <Input id="pay-ref" name="reference" maxLength={100} />
        </Field>
      </div>
      <Button type="submit" loading={pending} className="w-full">{pending ? "Saving..." : "Record payment"}</Button>
    </form>
  );
}

export function LedgerForm({ customerId }: { customerId: string }) {
  const [msg, action, pending] = useActionState(addLedgerEntry.bind(null, customerId), null);
  return (
    <form action={action} className="space-y-4">
      <Status msg={msg} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <Field label="Type">
          <Select id="led-type" name="type" defaultValue="opening">
            <option value="opening">Opening balance</option>
            <option value="adjust">Adjustment</option>
          </Select>
        </Field>
        <Field label="Direction">
          <Select id="led-side" name="side" defaultValue="debit">
            <option value="debit">Debit (customer owes)</option>
            <option value="credit">Credit (reduce dues)</option>
          </Select>
        </Field>
        <Field label="Amount">
          <Input id="led-amount" name="amount" type="number" min="0.01" step="0.01" required inputMode="decimal" className="tabular-nums" />
        </Field>
        <Field label="Note">
          <Input id="led-note" name="note" maxLength={200} />
        </Field>
      </div>
      <Button type="submit" variant="secondary" loading={pending} className="w-full">{pending ? "Saving..." : "Add entry"}</Button>
    </form>
  );
}
