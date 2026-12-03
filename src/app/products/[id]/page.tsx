import { notFound } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { PageHeader } from "@/components/ui/Page";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ProductForm, type ProductValues } from "./ProductForm";

export default async function Page({ params }: PageProps<"/products/[id]">) {
  const profile = await requireRole("admin", "inventory");
  const { id } = await params;
  const supabase = await createClient();
  const isNew = id === "new";

  const [{ data: cats }, productRes] = await Promise.all([
    supabase.from("categories").select("id, name").order("sort").order("name"),
    isNew
      ? Promise.resolve({ data: null })
      : supabase
          .from("products")
          .select("id, sku, name, category_id, hsn, gst_rate, price, mrp, unit, pack_size, image_url, images, active")
          .eq("id", id)
          .maybeSingle(),
  ]);
  const product = productRes.data as ProductValues | null;
  if (!isNew && !product) notFound();

  return (
    <AppShell profile={profile} title={isNew ? "New product" : "Edit product"}>
      <Link href="/products" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-fg md:min-h-0">
        <ChevronLeft className="size-4" aria-hidden="true" />
        Products
      </Link>
      <PageHeader title={isNew ? "New product" : `Edit ${product?.sku}`} description={isNew ? "Add a product to the catalog." : product?.name} />
      <ProductForm product={product} categories={cats ?? []} priceLocked={!isNew && profile.role !== "admin"} />
    </AppShell>
  );
}
