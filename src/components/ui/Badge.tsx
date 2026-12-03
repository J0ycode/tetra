import type { ReactNode } from "react";
import { cn } from "./cn";

export type Tone = "neutral" | "primary" | "success" | "warning" | "danger" | "info" | "violet" | "teal";

const tones: Record<Tone, string> = {
  neutral: "bg-[#EBEEF1] text-[#545969] dark:bg-white/10 dark:text-[#C1C9D2]",
  primary: "bg-[#E4E2FF] text-[#4F46C8] dark:bg-[#635BFF]/20 dark:text-[#B4AFFF]",
  success: "bg-[#D7F7C2] text-[#05690D] dark:bg-[#1F6B2A]/40 dark:text-[#8CE29A]",
  warning: "bg-[#FCEDB9] text-[#A82C00] dark:bg-[#8A4B00]/40 dark:text-[#F8C77A]",
  danger: "bg-[#FFE7F2] text-[#B3093C] dark:bg-[#B3093C]/30 dark:text-[#FF9EC2]",
  info: "bg-[#CFF5F6] text-[#0055BC] dark:bg-[#0055BC]/30 dark:text-[#8ACBFF]",
  violet: "bg-[#F2EBFF] text-[#7A2BC9] dark:bg-[#7A2BC9]/30 dark:text-[#D4B2FF]",
  teal: "bg-[#D1F5EC] text-[#00695C] dark:bg-[#00695C]/40 dark:text-[#7EE0CB]",
};

export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 rounded px-1.5 text-xs leading-none font-medium whitespace-nowrap", tones[tone], className)}>
      {children}
    </span>
  );
}

const statusTone: Record<string, Tone> = {
  placed: "info",
  needs_review: "warning",
  confirmed: "primary",
  packing: "violet",
  packed: "violet",
  invoiced: "teal",
  dispatched: "info",
  delivered: "success",
  cancelled: "danger",
};

export function statusLabel(status: string) {
  const s = status.replaceAll("_", " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone[status] ?? "neutral"}>{statusLabel(status)}</Badge>;
}

export function StockBadge({ stock, low = 10 }: { stock: number; low?: number }) {
  if (stock <= 0) return <Badge tone="danger">Out of stock</Badge>;
  if (stock <= low) return <Badge tone="warning"><span className="tabular-nums">{stock}</span> left</Badge>;
  return <Badge tone="success"><span className="tabular-nums">{stock}</span> in stock</Badge>;
}
