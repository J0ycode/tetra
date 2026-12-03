import { Badge, type Tone } from "@/components/ui/Badge";

export const PAY_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending_verification: { label: "To verify", tone: "warning" },
  cleared: { label: "Cleared", tone: "success" },
  bounced: { label: "Bounced", tone: "danger" },
  voided: { label: "Voided", tone: "danger" },
};

export function PaymentStatusBadge({ status }: { status: string }) {
  const s = PAY_STATUS[status] ?? { label: status, tone: "neutral" as Tone };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const receiptLabel = (no: number | string | null | undefined) => (no == null ? "—" : `R-${String(no).padStart(6, "0")}`);
