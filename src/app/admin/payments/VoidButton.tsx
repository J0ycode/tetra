"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { voidPayment } from "./actions";

export function VoidButton({ id }: { id: string }) {
  const [error, action, pending] = useActionState(voidPayment, null);
  return (
    <details className="relative z-[2] inline-block text-left">
      <summary className="inline-flex h-7 cursor-pointer list-none items-center rounded-md px-2 text-[13px] font-medium text-fg-2 hover:bg-hover hover:text-danger">Void</summary>
      <form action={action} className="absolute right-0 z-10 mt-1 w-64 space-y-2 rounded-lg border border-border bg-surface p-3 shadow-lg">
        <input type="hidden" name="id" value={id} />
        <label htmlFor={`void-${id}`} className="block text-[13px] font-medium">Reason</label>
        <Input id={`void-${id}`} name="reason" required maxLength={200} placeholder="e.g. cheque bounced" autoComplete="off" />
        <p className="text-xs text-fg-2">Posts a reversing debit to the customer ledger. This cannot be undone.</p>
        {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
        <Button type="submit" size="sm" variant="danger" disabled={pending} loading={pending} className="w-full">Void payment</Button>
      </form>
    </details>
  );
}
