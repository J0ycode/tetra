"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "./cn";

/** "Updated HH:MM IST" plus a refresh button that re-renders server components. `at` is the server render time. */
export function RefreshStamp({ at }: { at: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted">
      <span aria-live="polite">{pending ? "Refreshing…" : <>Updated <span className="tabular-nums">{at}</span> IST</>}</span>
      <button
        type="button"
        onClick={() => start(() => router.refresh())}
        disabled={pending}
        aria-label="Refresh data"
        title="Refresh"
        className="grid size-8 place-items-center rounded-md border border-border bg-surface text-fg-2 transition-colors duration-150 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60 motion-reduce:transition-none"
      >
        <RefreshCw className={cn("size-3.5", pending && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
      </button>
    </span>
  );
}
