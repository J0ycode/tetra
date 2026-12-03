import Link from "next/link";
import { Plus, Search, Store } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Badge } from "@/components/ui/Badge";
import { Button, LinkButton } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Field";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/Page";
import { requireRole } from "@/lib/auth";
import { STATES, inr } from "@/lib/gst";
import { sanitizeSearch } from "@/lib/util";
import { createClient } from "@/lib/supabase/server";

type Balance = { customer_id: string; outstanding: number; available_credit: number };

export default async function Page({ searchParams }: PageProps<"/customers">) {
  const profile = await requireRole("admin", "salesman");
  const { q } = await searchParams;
  const term = sanitizeSearch(typeof q === "string" ? q : "");
  const supabase = await createClient();

  let query = supabase
    .from("customers")
    .select("id, shop_name, phone, state_code, credit_limit, active")
    .order("shop_name")
    .limit(200);
  if (term) query = query.or(`shop_name.ilike.%${term}%,phone.ilike.%${term}%,gstin.ilike.%${term}%`);
  const { data: customers, error } = await query;

  const ids = (customers ?? []).map((c) => c.id);
  const { data: balances } = ids.length
    ? await supabase.from("customer_balances").select("customer_id, outstanding, available_credit").in("customer_id", ids)
    : { data: [] as Balance[] };
  const byId = new Map((balances as Balance[] | null ?? []).map((b) => [b.customer_id, b]));

  type C = NonNullable<typeof customers>[number];
  const credit = (c: C) => {
    const b = byId.get(c.id);
    const outstanding = Number(b?.outstanding ?? 0);
    const available = Number(b?.available_credit ?? c.credit_limit);
    return { outstanding, available, over: available < 0, limit: Number(c.credit_limit) };
  };
  const columns: Column<C>[] = [
    { key: "shop", header: "Shop", hideOnMobile: true, cell: (c) => <ShopCell c={c} over={credit(c).over} /> },
    { key: "phone", header: "Phone", cell: (c) => <span className="tabular-nums">{c.phone ?? "-"}</span> },
    { key: "state", header: "State", cell: (c) => STATES[c.state_code] ?? c.state_code },
    { key: "limit", header: "Credit limit", align: "right", cell: (c) => inr(credit(c).limit) },
    { key: "out", header: "Outstanding", align: "right", cell: (c) => inr(credit(c).outstanding) },
    {
      key: "avail",
      header: "Available",
      align: "right",
      cell: (c) => <span className={credit(c).over ? "font-semibold text-danger" : ""}>{inr(credit(c).available)}</span>,
    },
    { key: "util", header: "Utilisation", cell: (c) => <Utilisation {...credit(c)} />, className: "min-w-32" },
  ];

  return (
    <AppShell profile={profile} title="Customers">
      <PageHeader
        title="Customers"
        description="Shops, credit limits and balances."
        actions={
          <LinkButton href="/customers/new">
            <Plus className="size-4" aria-hidden="true" />
            Add customer
          </LinkButton>
        }
      />
      <div className="space-y-6">
        <form role="search" className="flex gap-2 rounded-lg border border-border bg-surface p-3">
          <label htmlFor="q" className="sr-only">Search customers</label>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <Input id="q" name="q" type="search" defaultValue={term} placeholder="Shop, phone or GSTIN" className="pl-9" />
          </div>
          <Button type="submit" variant="secondary">Search</Button>
        </form>

        {error ? (
          <ErrorState>Could not load customers.</ErrorState>
        ) : !customers?.length ? (
          <EmptyState icon={Store} title="No customers found" description={term ? "Try a different search." : "Add your first customer to get started."} />
        ) : (
          <DataTable caption="Customers" rows={customers} columns={columns} rowKey={(c) => c.id} mobileTitle={(c) => <ShopCell c={c} over={credit(c).over} />} />
        )}
      </div>
    </AppShell>
  );
}

function ShopCell({ c, over }: { c: { id: string; shop_name: string; active: boolean }; over: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`/customers/${c.id}`} className="inline-flex min-h-11 items-center font-medium text-fg hover:text-primary hover:underline md:min-h-0">
        {c.shop_name}
      </Link>
      {!c.active && <Badge>Inactive</Badge>}
      {over && <Badge tone="danger">Over limit</Badge>}
    </div>
  );
}

function Utilisation({ outstanding, limit, over }: { outstanding: number; limit: number; over: boolean }) {
  const pct = limit > 0 ? Math.min(100, Math.max(0, (outstanding / limit) * 100)) : outstanding > 0 ? 100 : 0;
  const color = over ? "bg-red-600" : pct >= 80 ? "bg-amber-500" : "bg-emerald-600";
  return (
    <div className="flex items-center gap-2">
      <div
        role="meter"
        aria-label="Credit utilisation"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted"
      >
        <div className={`h-full origin-left rounded-full ${color}`} style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
      <span className="w-9 text-right text-xs tabular-nums text-muted">{Math.round(pct)}%</span>
    </div>
  );
}
