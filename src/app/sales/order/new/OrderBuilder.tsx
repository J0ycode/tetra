"use client";

import { useActionState, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronLeft, ImageIcon, Minus, PackageSearch, Plus, Search, ShoppingCart, X } from "lucide-react";
import { placeOrder } from "@/app/sales/actions";
import { Badge, StockBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, FormError, Input, Textarea } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/Page";
import { calcGst, inr } from "@/lib/gst";

export type CatalogProduct = {
  id: string; name: string; unit: string; price: number; gst_rate: number;
  image_url: string | null; category_id: string | null; available: number;
};

type Cart = { clientId: string; items: Record<string, number>; notes: string };

const EVENT = "tetra-cart";
const keyFor = (customerId: string) => `cart:${customerId}`;

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

function parseCart(raw: string | null): Cart | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as Partial<Cart>;
    if (typeof c.clientId !== "string" || typeof c.items !== "object" || !c.items) return null;
    return { clientId: c.clientId, items: c.items, notes: typeof c.notes === "string" ? c.notes : "" };
  } catch {
    return null;
  }
}

export function clearCart(customerId: string) {
  localStorage.removeItem(keyFor(customerId));
  window.dispatchEvent(new Event(EVENT));
}

type Props = {
  customer: { id: string; shop_name: string };
  interstate: boolean;
  creditLimit: number;
  outstanding: number;
  availableCredit: number;
  categories: { id: string; name: string }[];
  products: CatalogProduct[];
  /** Salesman layout has a fixed bottom tab bar on mobile; the cart bar sits above it. */
  hasTabBar?: boolean;
};

export function OrderBuilder({ customer, interstate, creditLimit, outstanding, availableCredit, categories, products, hasTabBar = false }: Props) {
  const key = keyFor(customer.id);
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key), () => null);
  const cart = useMemo(() => parseCart(raw), [raw]);
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showCart, setShowCart] = useState(false);
  const [error, action, pending] = useActionState(placeOrder, null);

  function write(next: Cart) {
    localStorage.setItem(key, JSON.stringify(next));
    window.dispatchEvent(new Event(EVENT));
  }

  function setQty(productId: string, qty: number) {
    const base = cart ?? { clientId: crypto.randomUUID(), items: {}, notes: "" };
    const items = { ...base.items };
    const q = Math.max(0, Math.min(100000, Math.floor(qty) || 0));
    if (q > 0) items[productId] = q;
    else delete items[productId];
    write({ ...base, items });
  }

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lines = Object.entries(cart?.items ?? {})
    .map(([id, qty]) => ({ product: byId.get(id), qty }))
    .filter((l): l is { product: CatalogProduct; qty: number } => !!l.product && l.qty > 0);
  const totals = calcGst(lines.map((l) => ({ qty: l.qty, price: l.product.price, gst_rate: l.product.gst_rate })), interstate);
  const overCredit = creditLimit > 0 && totals.grand > availableCredit;
  const shortLines = lines.filter((l) => l.qty > l.product.available).length;

  const term = search.trim().toLowerCase();
  const visible = products.filter(
    (p) => (!category || p.category_id === category) && (!term || p.name.toLowerCase().includes(term)),
  );

  const count = lines.length;

  return (
    <div className="pb-20 lg:pb-0">
      <div className="mb-4">
        <Link href="/sales/order/new" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-fg md:min-h-0">
          <ChevronLeft className="size-4" aria-hidden="true" />
          Change customer
        </Link>
        <h1 className="text-xl font-semibold tracking-tight md:text-[22px]">{customer.shop_name}</h1>
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted">
          <span>Outstanding <span className="font-medium tabular-nums text-fg">{inr(outstanding)}</span></span>
          {creditLimit > 0 && (
            <span>Available credit <span className={`font-medium tabular-nums ${availableCredit < 0 ? "text-danger" : "text-fg"}`}>{inr(availableCredit)}</span></span>
          )}
          <span>{interstate ? "Inter-state (IGST)" : "Intra-state (CGST + SGST)"}</span>
        </p>
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-label="Catalog" className="min-w-0">
          <div className="sticky top-14 z-10 -mx-4 space-y-2 border-b border-border bg-bg px-4 py-3 sm:-mx-6 sm:px-6 md:top-0 lg:mx-0 lg:px-0">
            <label htmlFor="psearch" className="sr-only">Search products</label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <Input id="psearch" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products" className="pl-9" />
            </div>
            <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="group" aria-label="Categories">
              {[{ id: null, name: "All" }, ...categories].map((c) => (
                <button
                  key={c.id ?? "all"}
                  type="button"
                  aria-pressed={category === c.id}
                  onClick={() => setCategory(c.id)}
                  className={
                    category === c.id
                      ? "inline-flex min-h-11 shrink-0 items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-fg md:min-h-9"
                      : "inline-flex min-h-11 shrink-0 items-center rounded-full border border-border bg-surface px-4 text-sm font-medium text-fg hover:bg-surface-muted md:min-h-9"
                  }
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4">
            {!visible.length ? (
              <EmptyState icon={PackageSearch} title="No products found" description="Try another search or category." />
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {visible.map((p) => {
                  const qty = cart?.items[p.id] ?? 0;
                  return (
                    <li key={p.id} className={`flex flex-col overflow-hidden rounded-lg border bg-surface ${qty > 0 ? "border-primary" : "border-border"}`}>
                      <div className="grid aspect-[4/3] place-items-center bg-surface-muted">
                        {p.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element -- images come from an external bucket URL
                          <img src={p.image_url} alt={p.name} loading="lazy" className="size-full object-cover" />
                        ) : (
                          <ImageIcon className="size-6 text-muted" aria-hidden="true" />
                        )}
                      </div>
                      <div className="flex flex-1 flex-col gap-1.5 p-3">
                        <p className="line-clamp-2 text-sm font-medium text-fg">{p.name}</p>
                        <p className="text-sm">
                          <span className="font-semibold tabular-nums">{inr(p.price)}</span>
                          <span className="text-muted"> / {p.unit}</span>
                        </p>
                        <p className="text-xs text-muted">excl. GST · <span className="tabular-nums">{p.gst_rate}%</span> GST</p>
                        <div>
                          {p.available > 0 ? <StockBadge stock={p.available} /> : <Badge tone="danger">Out of stock · goes to review</Badge>}
                        </div>
                        <div className="mt-auto flex items-center gap-1 pt-2">
                          <button
                            type="button"
                            className="grid size-11 shrink-0 place-items-center rounded-md border border-border text-fg hover:bg-surface-muted disabled:opacity-40 md:size-9"
                            aria-label={`Decrease ${p.name}`}
                            onClick={() => setQty(p.id, qty - 1)}
                            disabled={qty === 0}
                          >
                            <Minus className="size-4" aria-hidden="true" />
                          </button>
                          <label htmlFor={`qty-${p.id}`} className="sr-only">Quantity of {p.name}</label>
                          <input
                            id={`qty-${p.id}`}
                            type="number"
                            inputMode="numeric"
                            min={0}
                            value={qty}
                            onChange={(e) => setQty(p.id, Number(e.target.value))}
                            className="h-11 w-full min-w-0 rounded-md border border-border bg-surface text-center text-sm tabular-nums md:h-9"
                          />
                          <button
                            type="button"
                            className="grid size-11 shrink-0 place-items-center rounded-md bg-primary text-primary-fg hover:bg-primary-hover md:size-9"
                            aria-label={`Increase ${p.name}`}
                            onClick={() => setQty(p.id, qty + 1)}
                          >
                            <Plus className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {showCart && (
          <div className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden" aria-hidden="true" onClick={() => setShowCart(false)} />
        )}

        <aside
          id="cart-panel"
          aria-label="Cart"
          onKeyDown={(e) => e.key === "Escape" && setShowCart(false)}
          className={`${showCart ? "fixed" : "hidden"} pb-safe inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-xl border-t border-border bg-surface lg:sticky lg:top-6 lg:z-auto lg:block lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:rounded-lg lg:border lg:pb-0 lg:shadow-sm`}
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold">
              Cart <span className="font-normal text-muted">· {count} item{count === 1 ? "" : "s"}</span>
            </h2>
            <button type="button" onClick={() => setShowCart(false)} className="grid size-11 place-items-center rounded-md hover:bg-surface-muted lg:hidden" aria-label="Close cart">
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-4">
            {!count ? (
              <p className="text-sm text-muted">Cart is empty. Add products from the catalog.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {lines.map((l) => (
                  <li key={l.product.id} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate">{l.product.name}</span>
                      <span className="text-xs text-muted tabular-nums">
                        {l.qty} × {inr(l.product.price)}
                        {l.qty > l.product.available && <span className="ml-1 font-medium text-warning">(short)</span>}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">{inr(l.qty * l.product.price)}</span>
                  </li>
                ))}
              </ul>
            )}
            <dl className="space-y-1.5 border-t border-border pt-3 text-sm tabular-nums">
              <Line label="Taxable" value={inr(totals.taxable)} />
              {interstate ? (
                <Line label="IGST" value={inr(totals.igst)} />
              ) : (
                <>
                  <Line label="CGST" value={inr(totals.cgst)} />
                  <Line label="SGST" value={inr(totals.sgst)} />
                </>
              )}
              <Line label="Round off" value={inr(totals.roundOff)} />
              <div className="flex justify-between pt-1 text-base font-semibold">
                <dt>Grand total</dt>
                <dd>{inr(totals.grand)}</dd>
              </div>
            </dl>
            {overCredit && (
              <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                Exceeds available credit ({inr(availableCredit)}). Order will go to review.
              </p>
            )}
            {shortLines > 0 && (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                {shortLines} line{shortLines === 1 ? "" : "s"} exceed available stock. Order will go to review.
              </p>
            )}
            <form action={action} className="space-y-3">
              <input type="hidden" name="customer_id" value={customer.id} />
              <input type="hidden" name="client_id" value={cart?.clientId ?? ""} />
              <input type="hidden" name="items" value={JSON.stringify(lines.map((l) => ({ product_id: l.product.id, qty: l.qty })))} />
              <Field label="Notes">
                <Textarea
                  id="notes"
                  name="notes"
                  maxLength={1000}
                  value={cart?.notes ?? ""}
                  onChange={(e) => cart && write({ ...cart, notes: e.target.value })}
                  disabled={!cart}
                  rows={2}
                />
              </Field>
              <FormError>{error}</FormError>
              <Button type="submit" size="lg" className="w-full" loading={pending} disabled={!count}>
                {pending ? "Placing…" : "Place order"}
              </Button>
            </form>
          </div>
        </aside>
      </div>

      {!showCart && (
        <div className={`fixed inset-x-0 z-30 border-t border-border bg-surface px-4 py-2 lg:hidden ${hasTabBar ? "bottom-[calc(3.5rem+env(safe-area-inset-bottom))] md:bottom-0 md:left-16" : "pb-safe bottom-0 md:left-16"}`}>
          <button
            type="button"
            className="flex min-h-12 w-full items-center justify-between gap-3 rounded-md bg-primary px-4 text-primary-fg hover:bg-primary-hover"
            aria-expanded={showCart}
            aria-controls="cart-panel"
            onClick={() => setShowCart(true)}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <ShoppingCart className="size-5" aria-hidden="true" />
              <span className="tabular-nums">{count}</span> item{count === 1 ? "" : "s"}
            </span>
            <span className="flex items-center gap-2 text-sm font-semibold">
              <span className="tabular-nums">{inr(totals.grand)}</span>
              <span className="font-medium">View cart</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
