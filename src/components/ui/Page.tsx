import type { ComponentType, ReactNode } from "react";
import { cn } from "./cn";

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3 md:mb-6">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-[-0.01em] text-fg md:text-[22px] md:leading-7">{title}</h1>
        {description && <p className="mt-1 text-sm text-fg-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-surface px-6 py-12 text-center">
      {Icon && (
        <span className="mb-3 grid size-9 place-items-center rounded-md bg-surface-muted text-fg-2">
          <Icon className="size-4" aria-hidden />
        </span>
      )}
      <p className="text-sm font-semibold text-fg">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-fg-2">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-md bg-[#FFE7F2] px-3 py-2 text-[13px] text-[#B3093C] dark:bg-[#B3093C]/25 dark:text-[#FF9EC2]">
      {children}
    </p>
  );
}

export function Stat({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "danger" | "success" }) {
  return (
    <div className="rounded-lg border border-border bg-surface px-4 py-3">
      <p className="text-[13px] text-fg-2">{label}</p>
      <p className={cn("mt-1 text-xl font-semibold tracking-tight tabular-nums md:text-[22px]", tone === "danger" ? "text-danger" : tone === "success" ? "text-success" : "text-fg")}>
        {value}
      </p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}
