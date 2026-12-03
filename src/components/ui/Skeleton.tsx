import { cn } from "./cn";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded bg-surface-muted motion-reduce:animate-none", className)} />;
}

/** Card-shaped placeholder: header bar plus `rows` lines. */
export function CardSkeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cn("rounded-lg border border-border bg-surface", className)}>
      <div className="border-b border-border px-4 py-3 md:px-5"><Skeleton className="h-4 w-32" /></div>
      <div className="space-y-3 p-4 md:p-5">
        {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-4 w-full" />)}
      </div>
    </div>
  );
}

export function StatRowSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-lg border border-border bg-surface px-4 py-3">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="mt-2 h-6 w-24" />
          <Skeleton className="mt-2 h-3 w-16" />
        </div>
      ))}
    </div>
  );
}
