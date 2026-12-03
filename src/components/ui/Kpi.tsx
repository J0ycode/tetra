import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "./cn";

/** Clickable KPI tile. `full` is the exact value shown as a tooltip and to screen readers when `value` is compact. */
export function Kpi({
  label,
  value,
  full,
  sub,
  href,
  tone,
}: {
  label: string;
  value: ReactNode;
  full?: string;
  sub?: ReactNode;
  href?: string;
  tone?: "danger" | "warning" | "success";
}) {
  const body = (
    <>
      <p className="text-[13px] text-fg-2">{label}</p>
      <p
        title={full}
        className={cn(
          "mt-1 text-xl font-semibold tracking-tight tabular-nums md:text-[22px] md:leading-7",
          tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : tone === "success" ? "text-success" : "text-fg",
        )}
      >
        {full ? <><span aria-hidden="true">{value}</span><span className="sr-only">{full}</span></> : value}
      </p>
      {sub && <div className="mt-1 min-h-4 text-xs text-muted">{sub}</div>}
    </>
  );
  const box = "block rounded-lg border border-border bg-surface px-4 py-3";
  if (!href) return <div className={box}>{body}</div>;
  return (
    <Link
      href={href}
      className={cn(
        box,
        "transition-[border-color,box-shadow] duration-150 hover:border-primary/40 hover:shadow-[0_2px_6px_rgba(0,0,0,.06)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none",
      )}
    >
      {body}
    </Link>
  );
}
