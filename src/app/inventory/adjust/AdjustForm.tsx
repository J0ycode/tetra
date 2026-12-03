"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, FormError, Input, Select } from "@/components/ui/Field";
import { adjustStock } from "../actions";
import { ADJUST_REASONS, reasonLabel } from "../_lib/reasons";

type Option = { id: string; sku: string; name: string; unit: string };

export function AdjustForm({ products }: { products: Option[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [product, setProduct] = useState("");
  const [direction, setDirection] = useState<"remove" | "add">("remove");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");

  const submit = () =>
    start(async () => {
      setError(null);
      setMessage(null);
      const n = Number(qty);
      const r = await adjustStock(product, direction === "remove" ? -n : n, reason);
      if (r.error) return setError(r.error);
      setMessage(r.message ?? "Saved.");
      setQty("");
    });

  return (
    <Card className="max-w-xl">
      <CardHeader title="Stock adjustment" description="On hand can never drop below the quantity reserved for open orders." />
      <CardBody className="space-y-4">
        <FormError>{error}</FormError>
        {message && (
          <p role="status" className="text-sm text-fg">
            {message}
          </p>
        )}
        <Field label="Product">
          <Select id="product" value={product} onChange={(e) => setProduct(e.target.value)}>
            <option value="">Choose product</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku})
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Change">
            <Select id="direction" value={direction} onChange={(e) => setDirection(e.target.value === "add" ? "add" : "remove")}>
              <option value="remove">Remove from stock</option>
              <option value="add">Add to stock</option>
            </Select>
          </Field>
          <Field label="Quantity">
            <Input id="qty" type="number" min={1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="tabular-nums" />
          </Field>
        </div>
        <Field label="Reason">
          <Select id="reason" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Choose reason</option>
            {ADJUST_REASONS.map((r) => (
              <option key={r} value={r}>
                {reasonLabel[r]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end">
          <Button loading={pending} onClick={submit}>
            Save adjustment
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
