"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, FormError, Input } from "@/components/ui/Field";
import { receiveReturn } from "./actions";

export type PendingReturn = {
  id: string;
  order_id: string;
  order_no: number;
  shop_name: string;
  product_name: string;
  sku: string;
  unit: string;
  qty: number;
  reason: string | null;
  created_at: string;
};

function CheckIn({ row }: { row: PendingReturn }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [good, setGood] = useState(String(row.qty));
  const [damaged, setDamaged] = useState("0");

  const submit = () =>
    start(async () => {
      setError(null);
      const g = Number(good);
      const d = Number(damaged);
      if (!Number.isInteger(g) || !Number.isInteger(d) || g < 0 || d < 0) return setError("Enter whole numbers.");
      if (g + d !== row.qty) return setError(`Good + damaged must equal ${row.qty}.`);
      const r = await receiveReturn(row.id, g, d);
      if (r.error) return setError(r.error);
      setMessage(r.message ?? "Checked in.");
    });

  return (
    <Card>
      <CardHeader
        title={`${row.product_name} · ${row.qty} ${row.unit}`}
        description={`${row.sku} · Order #${row.order_no} · ${row.shop_name}${row.reason ? ` · ${row.reason}` : ""}`}
      />
      <CardBody className="space-y-3">
        <FormError>{error}</FormError>
        {message ? (
          <p role="status" className="text-sm text-fg">{message}</p>
        ) : (
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <Field label="Good (back to stock)">
              <Input id={`good-${row.id}`} type="number" min={0} max={row.qty} inputMode="numeric" value={good} onChange={(e) => setGood(e.target.value)} className="tabular-nums" />
            </Field>
            <Field label="Damaged (write off)">
              <Input id={`damaged-${row.id}`} type="number" min={0} max={row.qty} inputMode="numeric" value={damaged} onChange={(e) => setDamaged(e.target.value)} className="tabular-nums" />
            </Field>
            <Button loading={pending} onClick={submit}>Check in</Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export function ReturnsList({ rows }: { rows: PendingReturn[] }) {
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <CheckIn key={r.id} row={r} />
      ))}
    </div>
  );
}
