"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { markBounced, verifyPayment } from "./actions";

export function VerifyActions({ id, cheque, canVerify = true }: { id: string; cheque: boolean; canVerify?: boolean }) {
  const [verifyError, verify, verifying] = useActionState(verifyPayment, null);
  const [bounceError, bounce, bouncing] = useActionState(markBounced, null);
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {canVerify && (
        <form action={verify}>
          <input type="hidden" name="id" value={id} />
          <Button type="submit" size="sm" disabled={verifying} loading={verifying}>{cheque ? "Cleared" : "Verify"}</Button>
        </form>
      )}
      {cheque && (
        <details className="relative z-[2] inline-block text-left">
          <summary className="inline-flex h-7 cursor-pointer list-none items-center rounded-md px-2 text-[13px] font-medium text-fg-2 hover:bg-hover hover:text-danger">Bounced</summary>
          <form action={bounce} className="absolute right-0 z-10 mt-1 w-64 space-y-2 rounded-lg border border-border bg-surface p-3 shadow-lg">
            <input type="hidden" name="id" value={id} />
            <label htmlFor={`bounce-${id}`} className="block text-[13px] font-medium">Reason</label>
            <Input id={`bounce-${id}`} name="reason" required maxLength={200} placeholder="e.g. insufficient funds" autoComplete="off" />
            {bounceError && <p role="alert" className="text-[13px] text-danger">{bounceError}</p>}
            <Button type="submit" size="sm" variant="danger" disabled={bouncing} loading={bouncing} className="w-full">Mark bounced</Button>
          </form>
        </details>
      )}
      {verifyError && <p role="alert" className="w-full text-right text-[13px] text-danger">{verifyError}</p>}
    </div>
  );
}
