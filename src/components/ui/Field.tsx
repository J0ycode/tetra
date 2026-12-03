import { cloneElement, isValidElement, useId, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { cn } from "./cn";

const control =
  "w-full rounded-md border border-border bg-surface px-3 text-sm text-fg placeholder:text-muted transition-colors shadow-[0_1px_1px_rgba(0,0,0,.04)] focus-visible:border-primary disabled:opacity-60 aria-[invalid=true]:border-danger";

export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cn(control, "min-h-10 md:min-h-8", className)} {...rest} />;
}

export function Select({ className, ...rest }: ComponentProps<"select">) {
  return <select className={cn(control, "min-h-10 pr-8 md:min-h-8", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: ComponentProps<"textarea">) {
  return <textarea className={cn(control, "min-h-20 py-2", className)} {...rest} />;
}

type ControlProps = { id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean };

/** Labels a single form control and wires hint/error via aria-describedby. */
export function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactElement<ControlProps>;
}) {
  const auto = useId();
  const id = (isValidElement(children) && children.props.id) || auto;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [children.props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("space-y-1", className)}>
      <label htmlFor={id} className="block text-sm font-medium text-fg">
        {label}
      </label>
      {cloneElement(children, { id, "aria-describedby": describedBy, "aria-invalid": error ? true : children.props["aria-invalid"] })}
      {hint && (
        <p id={hintId} className="text-[13px] text-fg-2">
          {hint}
        </p>
      )}
      <p id={errorId} aria-live="polite" className={error ? "text-[13px] text-danger" : "sr-only"}>
        {error}
      </p>
    </div>
  );
}

export function FormError({ children }: { children?: ReactNode }) {
  return (
    <p role="alert" aria-live="assertive" className={children ? "rounded-md bg-[#FFE7F2] px-3 py-2 text-[13px] text-[#B3093C] dark:bg-[#B3093C]/25 dark:text-[#FF9EC2]" : "sr-only"}>
      {children}
    </p>
  );
}
