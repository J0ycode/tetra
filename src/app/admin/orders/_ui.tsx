import { Badge } from "@/components/ui/Badge";
import { orderStatusLabel, orderStatusTone } from "./_shared";

export function OrderBadge({ status }: { status: string }) {
  return <Badge tone={orderStatusTone(status)}>{orderStatusLabel(status)}</Badge>;
}

/** A4 print rules shared by the printable sheets; screen chrome marked .no-print is hidden. */
export const PRINT_CSS = `
@page { size: A4; margin: 10mm; }
@media print {
  html, body { background: #fff !important; color: #000 !important; }
  .no-print, header, nav, aside, [data-skip-link] { display: none !important; }
  .print-sheet { box-shadow: none !important; border: 0 !important; margin: 0 !important; padding: 0 !important; max-width: none !important; }
  .page-break { break-before: page; }
  table { break-inside: auto; }
  tr { break-inside: avoid; }
}
`;
