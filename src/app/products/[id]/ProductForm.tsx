"use client";

import { useActionState, useRef, useState, useTransition, type ChangeEvent } from "react";
import { ImageIcon, Star, Trash2, Upload } from "lucide-react";
import { Button, LinkButton } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, FormError, Input, Select } from "@/components/ui/Field";
import { GST_RATES } from "@/lib/gst";
import { saveProduct, uploadProductPhoto } from "../actions";

export type ProductValues = {
  id: string;
  sku: string;
  name: string;
  category_id: string | null;
  hsn: string;
  gst_rate: number;
  price: number;
  mrp: number | null;
  unit: string;
  pack_size: number;
  image_url: string | null;
  images: string[];
  active: boolean;
};

export function ProductForm({
  product,
  categories,
  priceLocked = false,
}: {
  product: ProductValues | null;
  categories: { id: string; name: string }[];
  /** Store users may not change price, MRP or GST on an existing product (enforced by DB trigger too). */
  priceLocked?: boolean;
}) {
  const [error, action, pending] = useActionState(saveProduct.bind(null, product?.id ?? null), null);
  const p = product;
  const [images, setImages] = useState<string[]>(p?.images ?? []);

  return (
    <form action={action} className="space-y-6">
      <FormError>{error}</FormError>
      {images.map((url) => <input key={url} type="hidden" name="images" value={url} />)}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Basic" />
            <CardBody className="grid gap-4 md:grid-cols-2">
              <Field label="SKU">
                <Input id="sku" name="sku" required maxLength={40} defaultValue={p?.sku} />
              </Field>
              <Field label="Category">
                <Select id="category_id" name="category_id" defaultValue={p?.category_id ?? ""}>
                  <option value="">None</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <Field label="Name" className="md:col-span-2">
                <Input id="name" name="name" required maxLength={200} defaultValue={p?.name} />
              </Field>
              <label className="flex min-h-11 items-center gap-3 text-sm font-medium md:col-span-2">
                <input type="checkbox" name="active" defaultChecked={p?.active ?? true} className="size-4 accent-indigo-600" /> Active
              </label>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={priceLocked ? "Tax" : "Tax & pricing"} />
            <CardBody className="grid gap-4 md:grid-cols-2">
              <Field label="HSN" hint="4 to 8 digits">
                <Input id="hsn" name="hsn" required pattern="\d{4,8}" inputMode="numeric" defaultValue={p?.hsn} className="tabular-nums" />
              </Field>
              <Field label="GST %" hint={priceLocked ? "Only an admin can change this." : undefined}>
                {priceLocked ? (
                  <Input id="gst_rate" name="gst_rate" readOnly value={String(Number(p?.gst_rate ?? 0))} className="tabular-nums" />
                ) : (
                  <Select id="gst_rate" name="gst_rate" defaultValue={String(p ? Number(p.gst_rate) : 18)}>
                    {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
                  </Select>
                )}
              </Field>
              {priceLocked ? (
                <>
                  <input type="hidden" name="price" value={p?.price ?? ""} />
                  <input type="hidden" name="mrp" value={p?.mrp ?? ""} />
                </>
              ) : (
                <>
                  <Field label="Price (excl. GST)">
                    <Input id="price" name="price" type="number" min="0" step="0.01" required inputMode="decimal" defaultValue={p?.price} className="tabular-nums" />
                  </Field>
                  <Field label="MRP">
                    <Input id="mrp" name="mrp" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={p?.mrp ?? ""} className="tabular-nums" />
                  </Field>
                </>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Packaging" />
            <CardBody className="grid gap-4 md:grid-cols-2">
              <Field label="Unit">
                <Input id="unit" name="unit" required maxLength={20} defaultValue={p?.unit ?? "pcs"} />
              </Field>
              <Field label="Pack size">
                <Input id="pack_size" name="pack_size" type="number" min="1" step="1" required inputMode="numeric" defaultValue={p?.pack_size ?? 1} className="tabular-nums" />
              </Field>
            </CardBody>
          </Card>
        </div>

        <Card className="self-start">
          <CardHeader title="Photos" description="Up to 2. JPG, PNG or WebP, max 2 MB each. First photo is primary." />
          <CardBody className="grid grid-cols-2 gap-3">
            {[0, 1].map((slot) => (
              <PhotoSlot
                key={slot}
                slot={slot}
                url={images[slot] ?? null}
                disabled={slot > images.length}
                name={p?.name}
                onUploaded={(url) => setImages((cur) => (slot < cur.length ? cur.map((u, i) => (i === slot ? url : u)) : [...cur, url]))}
                onRemove={() => setImages((cur) => cur.filter((_, i) => i !== slot))}
                onMakePrimary={() => setImages((cur) => [cur[1], cur[0]])}
              />
            ))}
          </CardBody>
        </Card>
      </div>

      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <LinkButton href="/products" variant="secondary">Cancel</LinkButton>
        <Button type="submit" loading={pending}>{pending ? "Saving..." : "Save"}</Button>
      </div>
    </form>
  );
}

function PhotoSlot({
  slot,
  url,
  disabled,
  name,
  onUploaded,
  onRemove,
  onMakePrimary,
}: {
  slot: number;
  url: string | null;
  disabled: boolean;
  name: string | undefined;
  onUploaded: (url: string) => void;
  onRemove: () => void;
  onMakePrimary: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, startUpload] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const label = slot === 0 ? "Photo 1 (primary)" : "Photo 2";
  const alt = `${name || "Product"}${slot === 1 ? " photo 2" : ""}`;
  const inputId = `photo-${slot}`;

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    const sku = (e.target.form?.elements.namedItem("sku") as HTMLInputElement | null)?.value ?? "";
    const fd = new FormData();
    fd.set("sku", sku);
    fd.set("file", file);
    startUpload(async () => {
      try {
        const res = await uploadProductPhoto(fd);
        if ("error" in res) setError(res.error);
        else onUploaded(res.url);
      } catch {
        setError("Image upload failed. Try again.");
      }
    });
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-fg-2">{label}</p>
      <div className="grid aspect-square w-full place-items-center overflow-hidden rounded-md border border-border bg-surface-muted">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote R2 URL, no loader configured
          <img src={url} alt={alt} className="size-full object-cover" />
        ) : (
          <ImageIcon className="size-8 text-muted" aria-hidden="true" />
        )}
      </div>
      <input
        ref={fileRef}
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onPick}
      />
      <div className="flex flex-wrap gap-1">
        <Button
          size="sm"
          variant="secondary"
          loading={uploading}
          disabled={disabled}
          aria-label={`${url ? "Replace" : "Upload"} ${label.toLowerCase()}`}
          onClick={() => fileRef.current?.click()}
        >
          {!uploading && <Upload className="size-4" aria-hidden="true" />}
          {uploading ? "Uploading..." : url ? "Replace" : "Upload"}
        </Button>
        {url && (
          <Button size="sm" variant="ghost" aria-label={`Remove ${label.toLowerCase()}`} onClick={onRemove}>
            <Trash2 className="size-4" aria-hidden="true" />
          </Button>
        )}
        {url && slot === 1 && (
          <Button size="sm" variant="ghost" onClick={onMakePrimary}>
            <Star className="size-4" aria-hidden="true" /> Make primary
          </Button>
        )}
      </div>
      <p aria-live="polite" className="text-xs text-[#DF1B41]">{error}</p>
    </div>
  );
}
