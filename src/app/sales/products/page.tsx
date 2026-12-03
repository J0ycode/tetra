import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { ImageOff, PackageSearch, Search } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { StockBadge } from "@/components/ui/Badge";
import { Button, LinkButton } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Field";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/Page";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { cn } from "@/components/ui/cn";
import { requireRole } from "@/lib/auth";
import { inr } from "@/lib/format";
import { one, sanitizeSearch } from "@/lib/util";
import { createClient } from "@/lib/supabase/server";

type Row = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  price: number;
  gst_rate: number;
  mrp: number | null;
  image_url: string | null;
  available: number;
  low: number;
};

function Thumb({ src, className }: { src: string | null; className?: string }) {
  return src ? (
    // Remote R2 URLs; next/image remotePatterns are not configured for this bucket.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" className={cn("rounded-md border border-border bg-surface-muted object-cover", className)} />
  ) : (
    <span className={cn("grid place-items-center rounded-md border border-border bg-surface-muted text-muted", className)}>
      <ImageOff className="size-5" aria-hidden="true" />
    </span>
  );
}

async function Catalog({ term, category }: { term: string; category: string | null }) {
  const supabase = await createClient();
  let query = supabase
    .from("products")
    .select("id, name, sku, unit, price, gst_rate, mrp, image_url, stock(on_hand, reserved, reorder_level)")
    .eq("active", true)
    .order("name")
    .limit(1000);
  if (category) query = query.eq("category_id", category);
  if (term) query = query.or(`name.ilike.%${term}%,sku.ilike.%${term}%`);
  const { data, error } = await query;
  if (error) return <ErrorState>Could not load products.</ErrorState>;

  const rows: Row[] = data.map((p) => {
    const s = one(p.stock as { on_hand: number; reserved: number; reorder_level: number } | { on_hand: number; reserved: number; reorder_level: number }[] | null);
    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      unit: p.unit,
      price: Number(p.price),
      gst_rate: Number(p.gst_rate),
      mrp: p.mrp == null ? null : Number(p.mrp),
      image_url: p.image_url,
      available: s ? s.on_hand - s.reserved : 0,
      low: Math.max(s?.reorder_level ?? 0, 10),
    };
  });

  if (!rows.length) {
    return (
      <EmptyState
        icon={PackageSearch}
        title="No products found"
        description={term || category ? "Try a different search or category." : "No active products yet."}
        action={term || category ? <LinkButton href="/sales/products" variant="secondary">Clear filters</LinkButton> : undefined}
      />
    );
  }

  return (
    <>
      <p className="mb-3 text-xs text-muted">{rows.length} products · prices excl. GST</p>

      {/* Mobile / tablet: 2-column grid */}
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:hidden">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-col rounded-lg border border-border bg-surface p-3">
            <Thumb src={p.image_url} className="aspect-square w-full" />
            <p className="mt-2 line-clamp-2 text-sm font-medium text-fg" title={p.name}>{p.name}</p>
            <p className="mt-0.5 text-xs text-muted">{p.sku}</p>
            <p className="mt-1.5 text-sm font-semibold tabular-nums">
              {inr(p.price)} <span className="text-xs font-normal text-muted">/ {p.unit}</span>
            </p>
            <p className="text-xs text-muted tabular-nums">
              GST {p.gst_rate}%{p.mrp != null && ` · MRP ${inr(p.mrp)}`}
            </p>
            <div className="mt-2"><StockBadge stock={p.available} low={p.low} /></div>
          </li>
        ))}
      </ul>

      {/* Desktop: table */}
      <Card className="hidden max-h-[70vh] overflow-auto lg:block">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-surface text-left text-xs text-fg-2 shadow-[inset_0_-1px_0_var(--color-border)]">
            <tr>
              <th scope="col" className="px-5 py-2 font-medium">Product</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Price</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">GST</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">MRP</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Available</th>
              <th scope="col" className="px-5 py-2 text-right font-medium">Stock</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((p) => (
              <tr key={p.id} className="transition-colors duration-150 hover:bg-hover/60 motion-reduce:transition-none">
                <td className="px-5 py-2">
                  <span className="flex items-center gap-3">
                    <Thumb src={p.image_url} className="size-10 shrink-0" />
                    <span className="min-w-0">
                      <span className="block max-w-[360px] truncate font-medium text-fg" title={p.name}>{p.name}</span>
                      <span className="block text-xs text-muted">{p.sku} · {p.unit}</span>
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">{inr(p.price)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-fg-2">{p.gst_rate}%</td>
                <td className="px-3 py-2 text-right tabular-nums text-fg-2">{p.mrp != null ? inr(p.mrp) : "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.available}</td>
                <td className="px-5 py-2 text-right"><StockBadge stock={p.available} low={p.low} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

export default async function Page({ searchParams }: PageProps<"/sales/products">) {
  const profile = await requireRole("salesman", "admin");
  const { q, category } = await searchParams;
  const term = sanitizeSearch(typeof q === "string" ? q : "");
  const categoryId = typeof category === "string" && z.uuid().safeParse(category).success ? category : null;
  const supabase = await createClient();
  const { data: cats } = await supabase.from("categories").select("id, name").order("sort").order("name");

  const href = (cat: string | null) => {
    const p = new URLSearchParams();
    if (term) p.set("q", term);
    if (cat) p.set("category", cat);
    const s = p.toString();
    return s ? `/sales/products?${s}` : "/sales/products";
  };
  const chip = (on: boolean) =>
    cn(
      "inline-flex h-9 shrink-0 items-center rounded-full border px-3 text-sm font-medium transition-colors duration-150 motion-reduce:transition-none md:h-8",
      on ? "border-primary bg-primary-soft text-primary" : "border-border bg-surface text-fg-2 hover:bg-hover hover:text-fg",
    );

  return (
    <AppShell profile={profile} title="Products">
      <PageHeader
        title="Products"
        description="Live availability across the catalog."
        actions={<LinkButton href="/sales/order/new">Order this</LinkButton>}
      />
      <div className="space-y-4">
        <form role="search" className="flex gap-2 md:max-w-md">
          {categoryId && <input type="hidden" name="category" value={categoryId} />}
          <label htmlFor="q" className="sr-only">Search products</label>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <Input id="q" name="q" type="search" defaultValue={term} placeholder="Name or SKU" className="pl-9" />
          </div>
          <Button type="submit" variant="secondary">Search</Button>
        </form>
        {!!cats?.length && (
          <nav aria-label="Categories" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
            <ul className="flex gap-2 pb-1 md:flex-wrap">
              <li><Link href={href(null)} className={chip(!categoryId)} aria-current={!categoryId ? "page" : undefined}>All</Link></li>
              {cats.map((c) => (
                <li key={c.id}>
                  <Link href={href(c.id)} className={chip(categoryId === c.id)} aria-current={categoryId === c.id ? "page" : undefined}>{c.name}</Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <Suspense key={`${term}|${categoryId}`} fallback={<CardSkeleton rows={8} />}>
          <Catalog term={term} category={categoryId} />
        </Suspense>
      </div>
    </AppShell>
  );
}
