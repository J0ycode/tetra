import Link from "next/link";
import { Suspense } from "react";
import { FileMinus } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState, PageHeader } from "@/components/ui/Page";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { inr, shortDate } from "@/lib/format";
import { tdClass, thClass } from "../ui";
import { getCreditNotes } from "./data";

async function List() {
  const rows = await getCreditNotes();
  if (rows.length === 0) {
    return <EmptyState icon={FileMinus} title="No credit notes yet" description="A credit note is issued when the store checks in goods returned from a delivery." />;
  }
  return (
    <Card>
      <CardHeader title="Credit notes" description={`${rows.length} most recent`} />
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-border">
              <th className={thClass}>Credit note</th>
              <th className={thClass}>Date</th>
              <th className={thClass}>Customer</th>
              <th className={thClass}>Against</th>
              <th className={thClass}>Reason</th>
              <th className={`${thClass} text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-border last:border-0 hover:bg-hover">
                <td className={tdClass}>
                  <Link href={`/admin/credit-notes/${r.id}`} className="font-medium text-primary hover:underline">
                    {r.credit_note_no}
                  </Link>
                  {r.status !== "issued" && <Badge tone="danger" className="ml-2">{r.status}</Badge>}
                </td>
                <td className={`${tdClass} whitespace-nowrap`}>{shortDate(r.note_date)}</td>
                <td className={tdClass}>{r.buyer_name}</td>
                <td className={`${tdClass} whitespace-nowrap`}>
                  <Link href={`/admin/orders/${r.order_id}`} className="hover:underline">
                    {r.invoice_no ?? "-"}{r.order_no != null && ` · #${r.order_no}`}
                  </Link>
                </td>
                <td className={`${tdClass} max-w-64 truncate`} title={r.reason}>{r.reason}</td>
                <td className={`${tdClass} text-right tabular-nums`}>{inr(r.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default async function Page() {
  const profile = await requireRole("admin");
  return (
    <AppShell profile={profile} title="Credit notes">
      <PageHeader title="Credit notes" description="GST credit notes issued for returned goods." />
      <Suspense fallback={<CardSkeleton rows={8} />}>
        <List />
      </Suspense>
    </AppShell>
  );
}
