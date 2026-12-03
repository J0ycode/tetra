"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, FormError, Input, Select } from "@/components/ui/Field";
import type { Role } from "@/lib/auth";
import { createStaff, updateStaff } from "./actions";

const ROLE_LABEL: Record<Role, string> = { admin: "Admin", salesman: "Salesman", inventory: "Inventory" };

export function CreateStaffForm() {
  const [state, action, pending] = useActionState(createStaff, null);
  return (
    <form action={action} className="space-y-4">
      {state && !state.ok && <FormError>{state.message}</FormError>}
      {state?.ok && <p role="status" className="rounded-md bg-[#D7F7C2] px-3 py-2 text-[13px] text-[#05690D]">{state.message}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name"><Input name="full_name" required maxLength={120} autoComplete="off" /></Field>
        <Field label="Login ID" hint="Used to sign in. Lowercase letters, digits, . _ -">
          <Input name="login_id" required minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}" autoComplete="off" autoCapitalize="none" />
        </Field>
        <Field label="Password" hint="At least 8 characters."><Input name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" /></Field>
        <Field label="Role">
          <Select name="role" defaultValue="salesman">
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} loading={pending}>Create user</Button>
      </div>
    </form>
  );
}

export function StaffRowForm({ id, role, active, self }: { id: string; role: Role; active: boolean; self: boolean }) {
  const [state, action, pending] = useActionState(updateStaff, null);
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="current_active" value={String(active)} />
      <label className="sr-only" htmlFor={`role-${id}`}>Role</label>
      <Select id={`role-${id}`} name="role" defaultValue={role} disabled={self || pending} className="w-32"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
      </Select>
      <Button type="submit" size="sm" variant={active ? "secondary" : "primary"} disabled={self || pending}
        name="active" value={String(!active)}>
        {active ? "Deactivate" : "Activate"}
      </Button>
      {state && !state.ok && <p role="alert" className="w-full text-right text-[13px] text-danger">{state.message}</p>}
    </form>
  );
}
