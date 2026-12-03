import { pctDelta } from "@/lib/format";
import { cn } from "./cn";

/** ▲/▼ percent vs previous period. Muted "No prior data" when prev is 0. `invert` makes a rise red (e.g. receivables). */
export function Delta({ cur, prev, invert = false, label = "vs prev. period", className }: { cur: number; prev: number; invert?: boolean; label?: string; className?: string }) {
  const d = pctDelta(cur, prev);
  if (d === null) return <span className={cn("text-xs text-muted", className)}>No prior data</span>;
  const up = d > 0;
  const flat = Math.abs(d) < 0.05;
  const good = invert ? !up : up;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs tabular-nums", className)}>
      <span className={cn("font-medium", flat ? "text-muted" : good ? "text-success" : "text-danger")}>
        <span aria-hidden="true">{flat ? "–" : up ? "▲" : "▼"}</span>
        <span className="sr-only">{flat ? "No change" : up ? "Up" : "Down"}</span> {Math.abs(d).toFixed(1)}%
      </span>
      <span className="text-muted">{label}</span>
    </span>
  );
}
