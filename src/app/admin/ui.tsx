import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/** Right-side "View all" style link used in card headers. */
export function HeaderLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center text-[13px] font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-0">
      {children}
    </Link>
  );
}

/** Compact in-card empty message with an optional next action. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-4 py-8 text-center md:px-5">
      <p className="text-[13px] text-fg-2">{children}</p>
      {action && <div className="mt-2 text-[13px]">{action}</div>}
    </div>
  );
}

/** Full-row link list item: title left, value right, keyboard focusable. */
export function RowLink({ href, title, meta, value, valueSub, className }: { href: string; title: ReactNode; meta?: ReactNode; value?: ReactNode; valueSub?: ReactNode; className?: string }) {
  return (
    <li>
      <Link
        href={href}
        className={cn(
          "flex items-center justify-between gap-3 px-4 py-2.5 transition-colors duration-150 hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none md:px-5",
          className,
        )}
      >
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium text-fg">{title}</span>
          {meta && <span className="mt-0.5 block truncate text-xs text-muted">{meta}</span>}
        </span>
        {(value !== undefined || valueSub) && (
          <span className="shrink-0 text-right">
            <span className="block text-[13px] font-medium tabular-nums text-fg">{value}</span>
            {valueSub && <span className="mt-0.5 block text-xs tabular-nums text-muted">{valueSub}</span>}
          </span>
        )}
      </Link>
    </li>
  );
}

export const thClass = "sticky top-0 z-[1] h-9 bg-surface px-3 text-xs font-medium text-fg-2 first:pl-4 last:pr-4 md:first:pl-5 md:last:pr-5";
export const tdClass = "h-11 px-3 align-middle text-[13px] text-fg first:pl-4 last:pr-4 md:first:pl-5 md:last:pr-5";

export const MODE_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank", cheque: "Cheque", other: "Other" };
export const MODES = ["cash", "upi", "bank", "cheque", "other"] as const;
