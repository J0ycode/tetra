import type { Tone } from "@/components/ui/Badge";

export type OrderStatus =
  | "draft" | "placed" | "needs_review" | "confirmed" | "packing" | "packed"
  | "invoiced" | "dispatched" | "delivered" | "partially_delivered" | "delivery_failed" | "cancelled";

export type TabKey =
  | "review" | "new" | "topack" | "packing" | "packed" | "ready" | "out" | "delivered" | "issues" | "cancelled";

export type BulkAction = "confirm" | "start_packing" | "pick_list" | "dispatch" | "run_sheet";

export const TABS: { key: TabKey; label: string; statuses: OrderStatus[]; bulk: BulkAction[] }[] = [
  { key: "review", label: "Needs review", statuses: ["needs_review"], bulk: [] },
  { key: "new", label: "New", statuses: ["placed"], bulk: ["confirm", "pick_list"] },
  { key: "topack", label: "To pack", statuses: ["confirmed"], bulk: ["start_packing", "pick_list"] },
  { key: "packing", label: "Packing", statuses: ["packing"], bulk: ["pick_list"] },
  { key: "packed", label: "Packed", statuses: ["packed"], bulk: ["pick_list"] },
  { key: "ready", label: "Ready to dispatch", statuses: ["invoiced"], bulk: ["dispatch", "run_sheet"] },
  { key: "out", label: "Out for delivery", statuses: ["dispatched"], bulk: ["run_sheet"] },
  { key: "delivered", label: "Delivered", statuses: ["delivered"], bulk: [] },
  { key: "issues", label: "Issues", statuses: ["partially_delivered", "delivery_failed"], bulk: ["dispatch", "run_sheet"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled"], bulk: [] },
];

export function tabFor(key: string | undefined) {
  return TABS.find((t) => t.key === key) ?? TABS[0];
}

const LABELS: Record<OrderStatus, string> = {
  draft: "Draft",
  placed: "New",
  needs_review: "Needs review",
  confirmed: "Confirmed",
  packing: "Packing",
  packed: "Packed",
  invoiced: "Invoiced",
  dispatched: "Out for delivery",
  delivered: "Delivered",
  partially_delivered: "Partially delivered",
  delivery_failed: "Delivery failed",
  cancelled: "Cancelled",
};

const TONES: Record<OrderStatus, Tone> = {
  draft: "neutral",
  placed: "info",
  needs_review: "warning",
  confirmed: "primary",
  packing: "violet",
  packed: "violet",
  invoiced: "teal",
  dispatched: "info",
  delivered: "success",
  partially_delivered: "warning",
  delivery_failed: "danger",
  cancelled: "danger",
};

export function orderStatusLabel(s: string): string {
  return LABELS[s as OrderStatus] ?? s;
}

export function orderStatusTone(s: string): Tone {
  return TONES[s as OrderStatus] ?? "neutral";
}

export const INVOICED_OR_LATER: OrderStatus[] = ["invoiced", "dispatched", "delivered", "partially_delivered", "delivery_failed"];
export const ADMIN_CANCELLABLE: OrderStatus[] = ["draft", "placed", "needs_review", "confirmed", "packing", "packed"];
export const EWAY_THRESHOLD = 50000;

/** Age bucket for the board: amber past 4h, red past 24h. */
export function ageTone(createdAt: string, now: number): "ok" | "warn" | "late" {
  const h = (now - new Date(createdAt).getTime()) / 3600000;
  return h > 24 ? "late" : h > 4 ? "warn" : "ok";
}
