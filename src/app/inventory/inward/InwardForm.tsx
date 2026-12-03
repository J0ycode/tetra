"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, FormError, Input, Select } from "@/components/ui/Field";
import { receiveStock } from "../actions";

type Option = { id: string; sku: string; name: string; unit: string };
type Line = { key: number; product_id: string; qty: string };

export function InwardForm({ products }: { products: Option[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [supplier, setSupplier] = useState("");
  const [ref, setRef] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 0, product_id: "", qty: "" }]);

  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const submit = () =>
    start(async () => {
      setError(null);
      setMessage(null);
      const r = await receiveStock(
        lines.map((l) => ({ product_id: l.product_id, qty: Number(l.qty) })),
        supplier,
        ref,
      );
      if (r.error) return setError(r.error);
      setMessage(r.message ?? "Saved.");
      setLines([{ key: Date.now(), product_id: "", qty: "" }]);
      setRef("");
    });

  return (
    <Card>
      <CardHeader title="Received goods" />
      <CardBody className="space-y-4">
        <FormError>{error}</FormError>
        {message && (
          <p role="status" className="text-sm text-fg">
            {message}
          </p>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Supplier">
            <Input id="supplier" maxLength={120} value={supplier} onChange={(e) => setSupplier(e.target.value)} />
          </Field>
          <Field label="Bill / reference no.">
            <Input id="ref" maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} />
          </Field>
        </div>
        <ul className="space-y-2">
          {lines.map((l, idx) => (
            <li key={l.key} className="flex items-center gap-2">
              <Select aria-label={`Product, line ${idx + 1}`} value={l.product_id} onChange={(e) => update(l.key, { product_id: e.target.value })} className="flex-1">
                <option value="">Choose product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </Select>
              <Input
                aria-label={`Quantity, line ${idx + 1}`}
                type="number"
                min={1}
                inputMode="numeric"
                placeholder="Qty"
                value={l.qty}
                onChange={(e) => update(l.key, { qty: e.target.value })}
                className="w-24 tabular-nums"
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove line ${idx + 1}`}
                disabled={lines.length === 1}
                onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="secondary" onClick={() => setLines((ls) => [...ls, { key: Date.now(), product_id: "", qty: "" }])} disabled={lines.length >= 200}>
            <Plus className="size-4" aria-hidden="true" />
            Add line
          </Button>
          <Button loading={pending} onClick={submit}>
            Receive stock
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
