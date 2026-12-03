import Link from "next/link";
import { z } from "zod";
import { ChevronRight, Search, Store } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button, LinkButton } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/Page";
import { requireRole } from "@/lib/auth";
import { STATES } from "@/lib/gst";
import { one, sanitizeSearch } from "@/lib/util";
import { createClient } from "@/lib/supabase/server";
import { OrderBuilder, type CatalogProduct } from "./OrderBuilder";
import { SnapshotCustomers } from "@/app/sales/_offline/SnapshotCustomers";

export default async function Page({ searchParams }: PageProps<"/sales/order/new">) {
  const profile = await requireRole("salesman", "admin");
  const { customer, q } = await searchParams;
  const supabase = await createClient();
  const customerId = typeof customer === "string" && z.uuid().safeParse(customer).success ? customer : null;

  if (!customerId) {
    const term = sanitizeSearch(typeof q === "string" ? q : "");
    let query = supabase
      .from("customers")
      .select("id, shop_name, phone, state_code, credit_limit")
      .eq("active", true)
      .order("shop_name")
      .limit(100);
    if (profile.role === "salesman") query = query.eq("salesman_id", profile.id);
    if (term) query = query.or(`shop_name.ilike.%${term}%,phone.ilike.%${term}%`);
    const { data: customers, error } = await query;

    return (
      <AppShell profile={profile} title="New order">
        <PageHeader title="New order" description="Step 1 of 2: pick a customer." />
        <div className="mx-auto max-w-2xl space-y-4">
          <form role="search" className="flex gap-2">
            <label htmlFor="q" className="sr-only">Search customers</label>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <Input id="q" name="q" type="search" defaultValue={term} placeholder="Shop or phone" className="pl-9" />
            </div>
            <Button type="submit" variant="secondary">Search</Button>
          </form>
          {error ? (
            <ErrorState>Could not load customers.</ErrorState>
          ) : !customers?.length ? (
            <EmptyState icon={Store} title="No customers found" description={term ? "Try a different search." : "No active customers are assigned to you."} />
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
              {customers.map((c) => (
                <li key={c.id}>
                  <Link href={`/sales/order/new?customer=${c.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-surface-muted/60">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-fg">{c.shop_name}</span>
                      <span className="block text-xs text-muted">
                        <span className="tabular-nums">{c.phone ?? "-"}</span> · {STATES[c.state_code] ?? c.state_code}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {customers?.length ? (
            <SnapshotCustomers customers={customers.map((c) => ({ ...c, credit_limit: Number(c.credit_limit) }))} />
          ) : null}
        </div>
      </AppShell>
    );
  }

  const [cust, company, bal, cats, prods] = await Promise.all([
    supabase.from("customers").select("id, shop_name, phone, state_code, credit_limit, active").eq("id", customerId).maybeSingle(),
    supabase.from("company").select("state_code").eq("id", 1).maybeSingle(),
    supabase.from("customer_balances").select("outstanding, available_credit").eq("customer_id", customerId).maybeSingle(),
    supabase.from("categories").select("id, name").order("sort").order("name"),
    supabase
      .from("products")
      .select("id, name, unit, price, mrp, pack_size, gst_rate, image_url, category_id, stock(on_hand, reserved)")
      .eq("active", true)
      .order("name")
      .limit(2000),
  ]);

  if (!cust.data || !cust.data.active || !company.data || prods.error) {
    return (
      <AppShell profile={profile} title="New order">
        <div className="space-y-4">
          <ErrorState>
            {!company.data ? "Company settings missing." : !cust.data?.active ? "Customer not found or inactive." : "Could not load catalog."}
          </ErrorState>
          <LinkButton href="/sales/order/new" variant="secondary">Pick another customer</LinkButton>
        </div>
      </AppShell>
    );
  }

  const products: CatalogProduct[] = (prods.data ?? []).map((p) => {
    const s = one(p.stock as { on_hand: number; reserved: number } | { on_hand: number; reserved: number }[] | null);
    return {
      id: p.id,
      name: p.name,
      unit: p.unit,
      price: Number(p.price),
      gst_rate: Number(p.gst_rate),
      mrp: p.mrp == null ? null : Number(p.mrp),
      pack_size: Math.max(1, Number(p.pack_size) || 1),
      image_url: p.image_url,
      category_id: p.category_id,
      available: s ? s.on_hand - s.reserved : 0,
    };
  });

  return (
    <AppShell profile={profile} title="New order">
      <OrderBuilder
        customer={{ id: cust.data.id, shop_name: cust.data.shop_name }}
        interstate={company.data.state_code !== cust.data.state_code}
        creditLimit={Number(cust.data.credit_limit)}
        outstanding={Number(bal.data?.outstanding ?? 0)}
        availableCredit={Number(bal.data?.available_credit ?? cust.data.credit_limit)}
        categories={cats.data ?? []}
        products={products}
        hasTabBar={profile.role === "salesman"}
        snapshot={{ stateCode: cust.data.state_code, companyState: company.data.state_code, phone: cust.data.phone }}
      />
    </AppShell>
  );
}
