import { Suspense } from "react";
import { z } from "zod";
import { Wallet } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Badge } from "@/components/ui/Badge";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/Page";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { inr, istDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { CollectionForm } from "./CollectionForm";
import { PaymentStatusBadge, receiptLabel } from "./status";

const MODE_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank", cheque: "Cheque", other: "Other" };

type Row = {
  id: string; receipt_no: number; amount: number; mode: string; reference: string | null; status: string;
  cheque_date: string | null; received_at: string; void_reason: string | null; customers: { shop_name: string } | null;
};

export default async function Page({ searchParams }: PageProps<"/sales/collections">) {
  const profile = await requireRole("salesman");
  const sp = await searchParams;
  const customerId = typeof sp.customer === "string" && z.uuid().safeParse(sp.customer).success ? sp.customer : undefined;

  return (
    <AppShell profile={profile} title="Collections">
      <PageHeader title="Collections" description="Record payments collected in the field. Admin verifies before they reach the ledger." />
      <div className="grid gap-4 md:gap-6 lg:grid-cols-[22rem_1fr] lg:items-start">
        <Card aria-labelledby="col-h">
          <div className="border-b border-border px-4 py-3 md:px-5"><h2 id="col-h" className="text-sm font-semibold">Record collection</h2></div>
          <CardBody>
            <Suspense fallback={<CardSkeleton rows={4} />}>
              <FormLoader profileId={profile.id} customerId={customerId} />
            </Suspense>
          </CardBody>
        </Card>
        <Suspense fallback={<CardSkeleton rows={8} />}>
          <MyCollections profileId={profile.id} />
        </Suspense>
      </div>
    </AppShell>
  );
}

async function FormLoader({ profileId, customerId }: { profileId: string; customerId?: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("customers").select("id, shop_name").eq("salesman_id", profileId).eq("active", true).order("shop_name");
  if (error) return <ErrorState>Could not load customers.</ErrorState>;
  if (!data.length) return <p className="text-sm text-fg-2">No active customers are assigned to you.</p>;
  const pre = data.some((c) => c.id === customerId) ? customerId : undefined;
  return <CollectionForm customers={data} customerId={pre} />;
}

async function MyCollections({ profileId }: { profileId: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("payments")
    .select("id, receipt_no, amount, mode, reference, status, cheque_date, received_at, void_reason, customers(shop_name)")
    .eq("received_by", profileId)
    .order("received_at", { ascending: false })
    .limit(50)
    .overrideTypes<Row[], { merge: false }>();
  if (error) return <ErrorState>Could not load your collections. Refresh to try again.</ErrorState>;

  const pending = data.filter((p) => p.status === "pending_verification").reduce((s, p) => s + Number(p.amount), 0);
  return (
    <Card>
      <CardHeader title="My collections" description={pending ? `${inr(pending)} awaiting verification` : "Latest 50"} />
      {data.length === 0 ? (
        <div className="p-4 md:p-5"><EmptyState icon={Wallet} title="No collections yet" description="Collections you record appear here." /></div>
      ) : (
        <ul className="divide-y divide-border">
          {data.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-3 md:px-5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{p.customers?.shop_name ?? "—"}</p>
                <p className="text-xs text-fg-2 tabular-nums">
                  {receiptLabel(p.receipt_no)} · {istDateTime(p.received_at)}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-fg-2">
                  <Badge>{MODE_LABEL[p.mode] ?? p.mode}</Badge>
                  {p.reference && <span className="truncate">{p.reference}</span>}
                  {p.cheque_date && <span className="tabular-nums">dated {p.cheque_date}</span>}
                </p>
                {p.status === "bounced" && p.void_reason && <p className="mt-1 text-xs text-danger">{p.void_reason}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold tabular-nums">{inr(Number(p.amount))}</p>
                <div className="mt-1"><PaymentStatusBadge status={p.status} /></div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
