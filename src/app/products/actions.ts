"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { GST_RATES } from "@/lib/gst";
import { uploadProductImage } from "@/lib/r2";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  sku: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(200),
  category_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  hsn: z.string().trim().regex(/^\d{4,8}$/, "HSN must be 4-8 digits"),
  gst_rate: z.coerce.number().refine((v) => (GST_RATES as readonly number[]).includes(v), "Invalid GST rate"),
  price: z.coerce.number().min(0),
  mrp: z.union([z.literal(""), z.coerce.number().min(0)]).transform((v) => (v === "" ? null : v)),
  unit: z.string().trim().min(1).max(20),
  pack_size: z.coerce.number().int().min(1),
  active: z.literal("on").optional().transform((v) => v === "on"),
});

const MAX_IMAGE = 2 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

function isOurImageUrl(url: string): boolean {
  const base = process.env.R2_PUBLIC_URL?.replace(/\/$/, "");
  if (!base || !base.startsWith("https://")) return false;
  return url.startsWith(`${base}/products/`) && !url.includes("..") && /^[\w\-./:]+$/.test(url);
}


/** Upload one product photo (one request per photo keeps body size small). */
export async function uploadProductPhoto(form: FormData): Promise<{ url: string } | { error: string }> {
  await requireRole("admin", "inventory");
  const sku = z.string().trim().min(1).max(40).safeParse(form.get("sku"));
  if (!sku.success) return { error: "Enter the SKU before adding photos." };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo." };
  if (file.size > MAX_IMAGE || !IMAGE_TYPES.includes(file.type)) return { error: "Image must be JPG/PNG/WebP under 2 MB." };
  try {
    return { url: await uploadProductImage(file, sku.data) };
  } catch (e) {
    console.error("R2 upload failed", e);
    return { error: "Image upload failed. Try again." };
  }
}

export async function saveProduct(id: string | null, _: string | null, form: FormData): Promise<string | null> {
  const profile = await requireRole("admin", "inventory");
  const fields = Object.fromEntries([...form.entries()].filter(([k]) => k !== "images"));
  const parsed = schema.safeParse(fields);
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  const supabase = await createClient();
  // Photos already stored on this product (e.g. legacy URLs) stay allowed; new ones must be ours.
  const existing = id
    ? ((await supabase.from("products").select("images").eq("id", id).maybeSingle()).data?.images as string[] | undefined) ?? []
    : [];
  const images = z
    .array(z.string().max(500).refine((u) => existing.includes(u) || isOurImageUrl(u), "Invalid image URL"))
    .max(2)
    .refine((a) => new Set(a).size === a.length, "Duplicate photo")
    .safeParse(form.getAll("images").filter((v) => v !== ""));
  if (!images.success) return "Photos: up to 2 uploaded photos allowed.";

  const row: Record<string, unknown> = {
    ...parsed.data,
    images: images.data,
    image_url: images.data[0] ?? null,
    updated_at: new Date().toISOString(),
  };
  // Price, MRP and GST are admin-only once a product exists (DB trigger enforces this too).
  if (id && profile.role !== "admin") {
    delete row.price;
    delete row.mrp;
    delete row.gst_rate;
  }

  const { error } = id
    ? await supabase.from("products").update(row).eq("id", id)
    : await supabase.from("products").insert(row);
  if (error) return error.code === "23505" ? "SKU already exists." : error.message;

  revalidatePath("/products");
  redirect("/products");
}

const categorySchema = z.object({ name: z.string().trim().min(1).max(80) });

export async function createCategory(form: FormData): Promise<void> {
  await requireRole("admin", "inventory");
  const parsed = categorySchema.safeParse({ name: form.get("name") });
  if (!parsed.success) return;
  const supabase = await createClient();
  const { error } = await supabase.from("categories").insert(parsed.data);
  if (error && error.code !== "23505") throw new Error("Could not create category.");
  revalidatePath("/products");
}
