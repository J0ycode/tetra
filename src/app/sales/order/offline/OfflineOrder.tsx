"use client";

import { useEffect, useState } from "react";
import { ChevronRight, CloudOff, Search, Store } from "lucide-react";
import { Input } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/Page";
import { kvGet, type CatalogSnapshot, type SnapshotCustomer } from "@/app/sales/_offline/db";
import { OrderBuilder } from "../new/OrderBuilder";

type Loaded = { customers: SnapshotCustomer[]; catalog: CatalogSnapshot | null } | null;

/** Order builder fed from the IndexedDB snapshot; submits go to the outbox. */
export function OfflineOrder() {
  const [data, setData] = useState<Loaded>(null);
  const [picked, setPicked] = useState<SnapshotCustomer | null>(null);
  const [term, setTerm] = useState("");

  useEffect(() => {
    Promise.all([kvGet<SnapshotCustomer[]>("customers"), kvGet<CatalogSnapshot>("catalog")])
      .then(([customers, catalog]) => setData({ customers: customers ?? [], catalog: catalog ?? null }))
      .catch(() => setData({ customers: [], catalog: null }));
  }, []);

  if (!data) return <p className="text-sm text-muted">Loading offline data…</p>;

  const banner = (
    <p role="status" className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
      <CloudOff className="size-4 shrink-0" aria-hidden="true" />
      You are offline. Orders are saved on this device and sync when you reconnect.
      {data.catalog && <> Catalog from {new Date(data.catalog.savedAt).toLocaleString()}; stock and credit may be out of date.</>}
    </p>
  );

  if (!data.catalog) {
    return (
      <>
        {banner}
        <EmptyState icon={CloudOff} title="No offline catalog yet" description="Open a customer's order page once while online to save the catalog on this device." />
      </>
    );
  }

  if (picked) {
    const credit = picked.credit_limit ?? 0;
    return (
      <>
        {banner}
        <button type="button" onClick={() => setPicked(null)} className="mb-2 min-h-11 text-sm text-muted hover:text-fg md:min-h-0">
          ‹ Change customer
        </button>
        <OrderBuilder
          offline
          customer={{ id: picked.id, shop_name: picked.shop_name }}
          interstate={picked.state_code !== data.catalog.companyState}
          creditLimit={credit}
          outstanding={picked.outstanding ?? 0}
          availableCredit={picked.available_credit ?? credit}
          categories={data.catalog.categories}
          products={data.catalog.products}
        />
      </>
    );
  }

  const t = term.trim().toLowerCase();
  const list = data.customers.filter((c) => !t || c.shop_name.toLowerCase().includes(t) || (c.phone ?? "").includes(t));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {banner}
      <h1 className="text-xl font-semibold tracking-tight">New order (offline)</h1>
      <label htmlFor="oq" className="sr-only">Search customers</label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <Input id="oq" type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Shop or phone" className="pl-9" />
      </div>
      {!list.length ? (
        <EmptyState icon={Store} title="No saved customers" description="Customers you have seen while online appear here." />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => setPicked(c)} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-muted/60">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-fg">{c.shop_name}</span>
                  <span className="block text-xs text-muted tabular-nums">{c.phone ?? "-"}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
