import Link from "next/link";
import type { ComponentProps } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-fg shadow-[inset_0_1px_0_rgba(255,255,255,.12),0_1px_1px_rgba(0,0,0,.08)] hover:bg-primary-hover",
  secondary: "border border-border bg-surface text-fg shadow-[0_1px_1px_rgba(0,0,0,.04)] hover:bg-surface-muted",
  ghost: "text-fg-2 hover:bg-hover hover:text-fg",
  danger: "bg-[#DF1B41] text-white shadow-[0_1px_1px_rgba(0,0,0,.08)] hover:bg-[#C8153A]",
};

const sizes: Record<ButtonSize, string> = {
  sm: "min-h-9 px-2.5 text-[13px] md:min-h-7",
  md: "min-h-11 px-3 text-sm md:min-h-8",
  lg: "min-h-11 px-4 text-sm md:min-h-9",
  icon: "size-11 md:size-8",
};

export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cn(
    "inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50",
    variants[variant],
    sizes[size],
    className,
  );
}

type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

export function Button({ variant, size, loading, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

type LinkButtonProps = ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize };

export function LinkButton({ variant, size, className, ...rest }: LinkButtonProps) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}
