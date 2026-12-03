import Link from "next/link";
import { ImageIcon, Package, Plus, Search } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Badge, StockBadge } from "@/components/ui/Badge";
import { Button, LinkButton } from "@/components/ui/Button";
import { Card, CardBody } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Field";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/Page";
import { requireRole } from "@/lib/auth";
import { inr } from "@/lib/gst";
import { one, sanitizeSearch } from "@/lib/util";
import { createClient } from "@/lib/supabase/server";
import { createCategory } from "./actions";

type Row = {
  id: string;
  sku: string;
  name: string;
  hsn: string;
  gst_rate: number;
  price: number;
  unit: string;
  active: boolean;
  images: string[];
  categories: { name: string } | { name: string }[] | null;
  stock: { on_hand: number; reserved: number } | { on_hand: number; reserved: number }[] | null;
};

export default async function Page({ searchParams }: PageProps<"/products">) {
  const profile = await requireRole("admin", "inventory");
  const { q } = await searchParams;
  const term = sanitizeSearch(typeof q === "string" ? q : "");
  const supabase = await createClient();

  let query = supabase
    .from("products")
    .select("id, sku, name, hsn, gst_rate, price, unit, active, images, categories(name), stock(on_hand, reserved)")
    .order("name")
    .limit(200);
  if (term) query = query.or(`name.ilike.%${term}%,sku.ilike.%${term}%`);

  const [{ data, error }, { data: cats }] = await Promise.all([
    query,
    supabase.from("categories").select("id, name").order("sort").order("name"),
  ]);
  const rows = (data ?? []) as Row[];

  const isAdmin = profile.role === "admin";
  const columns: Column<Row>[] = [
    {
      key: "product",
      header: "Product",
      hideOnMobile: true,
      cell: (p) => <ProductCell p={p} />,
    },
    { key: "cat", header: "Category", cell: (p) => one(p.categories)?.name ?? "-" },
    { key: "hsn", header: "HSN", cell: (p) => <span className="tabular-nums">{p.hsn}</span> },
    { key: "gst", header: "GST", align: "right", cell: (p) => `${Number(p.gst_rate)}%` },
    ...(isAdmin ? [{
      key: "price",
      header: "Price / unit",
      align: "right",
      cell: (p) => (
        <>
          {inr(Number(p.price))} <span className="text-muted">/ {p.unit}</span>
        </>
      ),
    }] as Column<Row>[] : []),
    { key: "avail", header: "Available", cell: (p) => <StockBadge stock={available(p)} /> },
    {
      key: "status",
      header: "Status",
      cell: (p) => <Badge tone={p.active ? "success" : "neutral"}>{p.active ? "Active" : "Inactive"}</Badge>,
    },
  ];

  return (
    <AppShell profile={profile} title="Products">
      <PageHeader
        title="Products"
        description="Catalog, pricing and stock."
        actions={
          <LinkButton href="/products/new">
            <Plus className="size-4" aria-hidden="true" />
            Add product
          </LinkButton>
        }
      />
      <div className="space-y-6">
        <form role="search" className="flex gap-2 rounded-lg border border-border bg-surface p-3">
          <label htmlFor="q" className="sr-only">Search products</label>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <Input id="q" name="q" type="search" defaultValue={term} placeholder="Search name or SKU" className="pl-9" />
          </div>
          <Button type="submit" variant="secondary">Search</Button>
        </form>

        {error ? (
          <ErrorState>Could not load products.</ErrorState>
        ) : rows.length === 0 ? (
          <EmptyState icon={Package} title="No products found" description={term ? "Try a different search." : "Add your first product to get started."} />
        ) : (
          <DataTable caption="Products" rows={rows} columns={columns} rowKey={(p) => p.id} mobileTitle={(p) => <ProductCell p={p} />} />
        )}

        <Card aria-labelledby="cat-h" className="max-w-xl">
          <div className="border-b border-border px-4 py-3 md:px-5">
            <h2 id="cat-h" className="text-sm font-semibold">Categories</h2>
          </div>
          <CardBody className="space-y-3">
            <ul className="flex flex-wrap gap-2">
              {(cats ?? []).map((c) => <li key={c.id}><Badge>{c.name}</Badge></li>)}
              {cats?.length === 0 && <li className="text-muted">No categories yet.</li>}
            </ul>
            <form action={createCategory} className="flex gap-2">
              <label htmlFor="cat-name" className="sr-only">New category name</label>
              <Input id="cat-name" name="name" required maxLength={80} placeholder="New category" />
              <Button type="submit" variant="secondary">Add</Button>
            </form>
          </CardBody>
        </Card>
      </div>
    </AppShell>
  );
}

function available(p: Row): number {
  const s = one(p.stock);
  return s ? s.on_hand - s.reserved : 0;
}

function ProductCell({ p }: { p: Row }) {
  return (
    <Link href={`/products/${p.id}`} className="group flex min-h-11 items-center gap-3">
      <span className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-muted text-muted">
        {p.images?.[0] ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote R2 URL, no loader configured
          <img src={p.images[0]} alt="" loading="lazy" width={32} height={32} className="size-full object-cover" />
        ) : (
          <ImageIcon className="size-4" aria-hidden="true" />
        )}
        {p.images?.length === 2 && (
          <span className="absolute right-0 bottom-0 rounded-tl bg-fg/80 px-0.5 text-[9px] leading-tight font-semibold text-surface">
            2<span className="sr-only"> photos</span>
          </span>
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-medium text-fg group-hover:text-primary group-hover:underline">{p.name}</span>
        <span className="block text-xs tabular-nums text-muted">{p.sku}</span>
      </span>
    </Link>
  );
}
