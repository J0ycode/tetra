import { notFound } from "next/navigation";
import Link from "next/link";
import { BookOpen, ChevronLeft } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Badge } from "@/components/ui/Badge";
import { LinkButton } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState, PageHeader, Stat } from "@/components/ui/Page";
import { requireRole } from "@/lib/auth";
import { STATES, inr } from "@/lib/gst";
import { createClient } from "@/lib/supabase/server";
import { CustomerForm, LedgerForm, PaymentForm, type CustomerValues } from "./Forms";

type Entry = { id: number; type: string; debit: number; credit: number; note: string | null; created_at: string };

export default async function Page({ params }: PageProps<"/customers/[id]">) {
  const profile = await requireRole("admin", "salesman");
  const isAdmin = profile.role === "admin";
  const { id } = await params;
  const supabase = await createClient();

  const { data: salesmen } = isAdmin
    ? await supabase.from("profiles").select("id, full_name").eq("role", "salesman").eq("active", true).order("full_name")
    : { data: [] };

  if (id === "new") {
    return (
      <AppShell profile={profile} title="New customer">
        <BackLink />
        <PageHeader title="New customer" description="Add a shop and its credit terms." />
        <Card className="max-w-3xl">
          <CardBody>
            <CustomerForm customer={null} isAdmin={isAdmin} salesmen={salesmen ?? []} />
          </CardBody>
        </Card>
      </AppShell>
    );
  }

  const [{ data: customer }, { data: ledger }, { data: balance }] = await Promise.all([
    supabase
      .from("customers")
      .select("id, shop_name, contact_name, phone, gstin, state_code, address, salesman_id, credit_limit, credit_days, active")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("customer_ledger")
      .select("id, type, debit, credit, note, created_at")
      .eq("customer_id", id)
      .order("created_at")
      .order("id"),
    supabase.from("customer_balances").select("outstanding, available_credit").eq("customer_id", id).maybeSingle(),
  ]);
  if (!customer) notFound();
  const c = customer as CustomerValues;

  const rows: (Entry & { balance: number })[] = [];
  for (const e of (ledger ?? []) as Entry[]) {
    const prev = rows.at(-1)?.balance ?? 0;
    rows.push({ ...e, balance: prev + Number(e.debit) - Number(e.credit) });
  }
  const available = Number(balance?.available_credit ?? c.credit_limit);

  const outstanding = Number(balance?.outstanding ?? 0);
  type Row = (typeof rows)[number];
  const columns: Column<Row>[] = [
    { key: "date", header: "Date", hideOnMobile: true, cell: (e) => <span className="tabular-nums">{new Date(e.created_at).toLocaleDateString("en-IN")}</span> },
    { key: "type", header: "Type", hideOnMobile: true, cell: (e) => <span className="capitalize">{e.type.replace("_", " ")}</span> },
    { key: "note", header: "Note", cell: (e) => e.note ?? "" },
    { key: "debit", header: "Debit", align: "right", cell: (e) => (Number(e.debit) ? inr(Number(e.debit)) : "") },
    { key: "credit", header: "Credit", align: "right", cell: (e) => (Number(e.credit) ? inr(Number(e.credit)) : "") },
    { key: "bal", header: "Balance", align: "right", cell: (e) => <span className="font-medium">{inr(e.balance)}</span> },
  ];

  return (
    <AppShell profile={profile} title={c.shop_name}>
      <BackLink />
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {c.shop_name}
            {!c.active && <Badge>Inactive</Badge>}
            {available < 0 && <Badge tone="danger">Over limit</Badge>}
          </span>
        }
        description={STATES[c.state_code] ?? c.state_code}
      />
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Credit limit" value={inr(Number(c.credit_limit))} />
          <Stat label="Credit days" value={c.credit_days} />
          <Stat label="Outstanding" value={inr(outstanding)} />
          <Stat label="Available" value={inr(available)} tone={available < 0 ? "danger" : undefined} sub={available < 0 ? "Over limit" : undefined} />
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            {isAdmin ? (
              <Card aria-labelledby="edit-h">
                <div className="border-b border-border px-4 py-3 md:px-5"><h2 id="edit-h" className="text-sm font-semibold">Details</h2></div>
                <CardBody>
                  <CustomerForm customer={c} isAdmin salesmen={salesmen ?? []} />
                </CardBody>
              </Card>
            ) : (
              <Card>
                <CardHeader title="Details" />
                <CardBody>
                  <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                    <Detail label="Contact">{c.contact_name ?? "-"}</Detail>
                    <Detail label="Phone"><span className="tabular-nums">{c.phone ?? "-"}</span></Detail>
                    <Detail label="GSTIN"><span className="tabular-nums">{c.gstin ?? "-"}</span></Detail>
                    <Detail label="State">{STATES[c.state_code] ?? c.state_code}</Detail>
                    <Detail label="Address" className="sm:col-span-2">{c.address ?? "-"}</Detail>
                  </dl>
                </CardBody>
              </Card>
            )}
          </div>
          <div className="space-y-6">
            <Card aria-labelledby="pay-h">
              <div className="border-b border-border px-4 py-3 md:px-5"><h2 id="pay-h" className="text-sm font-semibold">Record payment</h2></div>
              <CardBody>
                {isAdmin ? (
                  <PaymentForm customerId={c.id} />
                ) : (
                  <LinkButton href={`/sales/collections?customer=${c.id}`} className="w-full">Record payment</LinkButton>
                )}
              </CardBody>
            </Card>
            {isAdmin && (
              <Card aria-labelledby="adj-h">
                <div className="border-b border-border px-4 py-3 md:px-5"><h2 id="adj-h" className="text-sm font-semibold">Opening balance / adjustment</h2></div>
                <CardBody><LedgerForm customerId={c.id} /></CardBody>
              </Card>
            )}
          </div>
        </div>

        <section aria-labelledby="led-h" className="space-y-3">
          <h2 id="led-h" className="text-base font-semibold">Ledger</h2>
          {rows.length === 0 ? (
            <EmptyState icon={BookOpen} title="No ledger entries yet" description="Invoices, payments and adjustments will appear here." />
          ) : (
            <DataTable
              caption="Ledger"
              rows={rows}
              columns={columns}
              rowKey={(e) => String(e.id)}
              mobileTitle={(e) => (
                <p className="flex justify-between text-sm">
                  <span className="font-medium capitalize">{e.type.replace("_", " ")}</span>
                  <span className="tabular-nums text-muted">{new Date(e.created_at).toLocaleDateString("en-IN")}</span>
                </p>
              )}
            />
          )}
        </section>
      </div>
    </AppShell>
  );
}

function BackLink() {
  return (
    <Link href="/customers" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-fg md:min-h-0">
      <ChevronLeft className="size-4" aria-hidden="true" />
      Customers
    </Link>
  );
}

function Detail({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-fg">{children}</dd>
    </div>
  );
}
