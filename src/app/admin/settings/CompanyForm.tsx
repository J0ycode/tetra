"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/Field";
import { STATES } from "@/lib/gst";
import { saveCompany } from "./actions";

export type CompanyValues = { name: string; gstin: string | null; state_code: string; address: string | null };

const stateOptions = Object.entries(STATES).sort(([a], [b]) => a.localeCompare(b));

export function CompanyForm({ company }: { company: CompanyValues | null }) {
  const [state, action, pending] = useActionState(saveCompany, null);
  return (
    <form action={action} className="space-y-4">
      {state && !state.ok && <FormError>{state.message}</FormError>}
      {state?.ok && <p role="status" className="rounded-md bg-[#D7F7C2] px-3 py-2 text-[13px] text-[#05690D]">{state.message}</p>}
      <Field label="Legal name">
        <Input name="name" required maxLength={200} defaultValue={company?.name ?? ""} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="State">
          <Select name="state_code" required defaultValue={company?.state_code ?? ""}>
            <option value="" disabled>Select state</option>
            {stateOptions.map(([code, name]) => <option key={code} value={code}>{code} - {name}</option>)}
          </Select>
        </Field>
        <Field label="GSTIN" hint="15 characters; the first two digits must match the state code.">
          <Input name="gstin" maxLength={15} pattern="[0-9]{2}[A-Za-z0-9]{13}" defaultValue={company?.gstin ?? ""} className="uppercase tabular-nums" autoComplete="off" />
        </Field>
      </div>
      <Field label="Address">
        <Textarea name="address" maxLength={500} rows={3} defaultValue={company?.address ?? ""} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} loading={pending}>Save changes</Button>
      </div>
    </form>
  );
}
