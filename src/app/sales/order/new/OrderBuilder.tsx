"use client";

import { useActionState, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ImageIcon, Minus, PackageSearch, Plus, Search, ShoppingCart, X } from "lucide-react";
import { placeOrder, type PlaceOrderState } from "@/app/sales/actions";
import { Badge, StockBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, FormError, Input, Textarea } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/Page";
import { calcGst, inr, roundTo } from "@/lib/gst";
import { kvSet, putOutbox, saveCustomers } from "@/app/sales/_offline/db";
import { isNetworkError } from "@/app/sales/_offline/sync";

export type CatalogProduct = {
  id: string; name: string; unit: string; price: number; gst_rate: number;
  mrp: number | null; pack_size: number;
  image_url: string | null; category_id: string | null; available: number;
};

/** `names` remembers product names so lines that drop out of the catalog can still be listed. */
type Cart = { clientId: string; items: Record<string, number>; notes: string; names?: Record<string, string> };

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
    return {
      clientId: c.clientId,
      items: c.items,
      notes: typeof c.notes === "string" ? c.notes : "",
      names: typeof c.names === "object" && c.names ? c.names : {},
    };
  } catch {
    return null;
  }
}

/** Clears the cart only if it still belongs to the given order (same client id). */
export function clearCart(customerId: string, clientId?: string | null) {
  const key = keyFor(customerId);
  if (clientId) {
    const cart = parseCart(localStorage.getItem(key));
    if (cart && cart.clientId !== clientId) return;
  }
  localStorage.removeItem(key);
  window.dispatchEvent(new Event(EVENT));
}

/**
 * After an order is accepted: give the cart a fresh client id at once, and keep only
 * what was added or changed after submit, so a retry can never be swallowed by the old id.
 */
function rotateCart(customerId: string, sentClientId: string, sent: Record<string, number> | null) {
  const key = keyFor(customerId);
  const cart = parseCart(localStorage.getItem(key));
  if (!cart || cart.clientId !== sentClientId) return;
  const items = { ...cart.items };
  if (sent) {
    for (const [id, qty] of Object.entries(sent)) {
      const left = (items[id] ?? 0) - qty;
      if (left > 0) items[id] = left;
      else delete items[id];
    }
  }
  const empty = Object.keys(items).length === 0;
  if (empty) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify({ ...cart, clientId: crypto.randomUUID(), items, notes: sent ? "" : cart.notes }));
  window.dispatchEvent(new Event(EVENT));
}

function sentItems(form: FormData): Record<string, number> {
  try {
    const arr = JSON.parse(String(form.get("items") ?? "[]")) as { product_id: string; qty: number }[];
    return Object.fromEntries(arr.map((i) => [i.product_id, i.qty]));
  } catch {
    return {};
  }
}

const priceWithGst = (p: CatalogProduct) => roundTo(p.price * (1 + p.gst_rate / 100));

function packLabel(qty: number, pack: number, unit: string) {
  if (pack <= 1) return null;
  const packs = Math.floor(qty / pack);
  const loose = qty % pack;
  return `${packs} × ${pack} = ${qty} ${unit}${loose ? ` (${loose} loose)` : ""}`;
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
  /** When given, the catalog and this customer are snapshotted to IndexedDB for offline use. */
  snapshot?: { stateCode: string; companyState: string; phone: string | null };
  /** Rendered from the offline snapshot: submits always go to the outbox. */
  offline?: boolean;
};

export function OrderBuilder({ customer, interstate, creditLimit, outstanding, availableCredit, categories, products, hasTabBar = false, snapshot, offline = false }: Props) {
  const key = keyFor(customer.id);
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key), () => null);
  const cart = useMemo(() => parseCart(raw), [raw]);
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showCart, setShowCart] = useState(false);
  const router = useRouter();
  const [queued, setQueued] = useState(false);
  const snapState = snapshot?.stateCode;
  const snapCompany = snapshot?.companyState;
  const snapPhone = snapshot?.phone ?? null;

  useEffect(() => {
    if (!snapState || !snapCompany) return;
    kvSet("catalog", { savedAt: Date.now(), companyState: snapCompany, categories, products })
      .then(() =>
        saveCustomers([{ id: customer.id, shop_name: customer.shop_name, phone: snapPhone, state_code: snapState, credit_limit: creditLimit, outstanding, available_credit: availableCredit }]),
      )
      .catch((e) => console.error("Offline snapshot failed", e));
  }, [snapState, snapCompany, snapPhone, categories, products, customer.id, customer.shop_name, creditLimit, outstanding, availableCredit]);

  /** Saves the order to the outbox and rotates the cart exactly as an accepted order would. */
  async function queueOffline(form: FormData, clientId: string) {
    const items = JSON.parse(String(form.get("items") ?? "[]")) as { product_id: string; qty: number }[];
    if (!clientId || !items.length) throw new Error("Empty order");
    await putOutbox({ client_id: clientId, customer_id: customer.id, shop_name: customer.shop_name, items, notes: String(form.get("notes") ?? ""), queuedAt: Date.now() });
    rotateCart(customer.id, clientId, sentItems(form));
    setQueued(true);
  }

  const [state, action, pending] = useActionState(async (prev: PlaceOrderState, form: FormData): Promise<PlaceOrderState> => {
    const clientId = String(form.get("client_id") ?? "");
    setQueued(false);
    if (offline || !navigator.onLine) {
      try {
        await queueOffline(form, clientId);
        return null;
      } catch {
        return { ok: false, error: "Could not save the order offline. Please try again." };
      }
    }
    let res: PlaceOrderState;
    try {
      res = await placeOrder(prev, form);
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      try {
        await queueOffline(form, clientId);
        return null;
      } catch {
        return { ok: false, error: "No connection, and the order could not be saved offline." };
      }
    }
    if (res?.ok) {
      rotateCart(customer.id, clientId, sentItems(form));
      router.push(`/sales/orders/${res.orderId}?placed=1`);
    } else if (res?.existing) {
      // Old id already used: keep the lines, new id, so the salesman can place them as a new order.
      rotateCart(customer.id, clientId, null);
    }
    return res;
  }, null);
  const error = state && !state.ok && !state.existing ? state.error : null;
  const existing = state && !state.ok ? state.existing : undefined;

  function write(next: Cart) {
    localStorage.setItem(key, JSON.stringify(next));
    window.dispatchEvent(new Event(EVENT));
  }

  function setQty(product: CatalogProduct, qty: number) {
    const base = cart ?? { clientId: crypto.randomUUID(), items: {}, notes: "" };
    const items = { ...base.items };
    const names = { ...base.names };
    const q = Math.max(0, Math.min(100000, Math.floor(qty) || 0));
    if (q > 0) {
      items[product.id] = q;
      names[product.id] = product.name;
    } else {
      delete items[product.id];
      delete names[product.id];
    }
    write({ ...base, items, names });
  }

  function removeMissing() {
    if (!cart) return;
    const items = { ...cart.items };
    const names = { ...cart.names };
    for (const m of missing) {
      delete items[m.id];
      delete names[m.id];
    }
    write({ ...cart, items, names });
  }

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lines = Object.entries(cart?.items ?? {})
    .map(([id, qty]) => ({ product: byId.get(id), qty }))
    .filter((l): l is { product: CatalogProduct; qty: number } => !!l.product && l.qty > 0);
  const missing = Object.entries(cart?.items ?? {})
    .filter(([id, qty]) => qty > 0 && !byId.has(id))
    .map(([id]) => ({ id, name: cart?.names?.[id] ?? "Unknown product" }));
  const totals = calcGst(lines.map((l) => ({ qty: l.qty, price: l.product.price, gst_rate: l.product.gst_rate })), interstate);
  const cashOnly = creditLimit <= 0;
  const overCredit = !cashOnly && totals.grand > availableCredit;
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
              <ul className="grid grid-cols-1 gap-3 min-[401px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-4">
                {visible.map((p) => {
                  const qty = cart?.items[p.id] ?? 0;
                  return (
                    <li key={p.id} className={`flex flex-row overflow-hidden min-[401px]:flex-col rounded-lg border bg-surface ${qty > 0 ? "border-primary" : "border-border"}`}>
                      <div className="grid w-24 shrink-0 place-items-center bg-surface-muted min-[401px]:aspect-[4/3] min-[401px]:w-auto">
                        {p.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element -- images come from an external bucket URL
                          <img src={p.image_url} alt={p.name} loading="lazy" className="size-full object-cover" />
                        ) : (
                          <ImageIcon className="size-6 text-muted" aria-hidden="true" />
                        )}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3">
                        <p className="line-clamp-2 text-sm font-medium text-fg">{p.name}</p>
                        <p className="text-sm">
                          <span className="font-semibold tabular-nums">{inr(p.price)}</span>
                          <span className="text-muted"> / {p.unit}</span>
                        </p>
                        <p className="text-xs text-muted tabular-nums">
                          {inr(p.price)} + GST {p.gst_rate}% = <span className="font-medium text-fg">{inr(priceWithGst(p))}</span>
                        </p>
                        {(p.mrp != null || p.pack_size > 1) && (
                          <p className="text-xs text-muted tabular-nums">
                            {p.mrp != null && <>MRP {inr(p.mrp)}</>}
                            {p.mrp != null && p.pack_size > 1 && " · "}
                            {p.pack_size > 1 && <>Case of {p.pack_size}</>}
                          </p>
                        )}
                        <div>
                          {p.available > 0 ? <StockBadge stock={p.available} /> : <Badge tone="danger">Out of stock · goes to review</Badge>}
                        </div>
                        <div className="mt-auto flex items-center gap-1 pt-2">
                          <button
                            type="button"
                            className="grid size-11 shrink-0 place-items-center rounded-md border border-border text-fg hover:bg-surface-muted disabled:opacity-40 md:size-9"
                            aria-label={`Decrease ${p.name}`}
                            onClick={() => setQty(p, Math.max(0, Math.ceil(qty / p.pack_size) - 1) * p.pack_size)}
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
                            step={p.pack_size}
                            value={qty}
                            onChange={(e) => setQty(p, Number(e.target.value))}
                            className="h-11 w-full min-w-16 flex-1 rounded-md border border-border bg-surface text-center text-sm tabular-nums md:h-9"
                          />
                          <button
                            type="button"
                            className="grid size-11 shrink-0 place-items-center rounded-md bg-primary text-primary-fg hover:bg-primary-hover md:size-9"
                            aria-label={`Increase ${p.name}`}
                            onClick={() => setQty(p, (Math.floor(qty / p.pack_size) + 1) * p.pack_size)}
                          >
                            <Plus className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                        {qty > 0 && p.pack_size > 1 && (
                          <p className="text-xs text-muted tabular-nums">{packLabel(qty, p.pack_size, p.unit)}</p>
                        )}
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
            {missing.length > 0 && (
              <div role="alert" className="space-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                <p>
                  {missing.length === 1 ? "This item is" : "These items are"} no longer in the catalog and will not be ordered:{" "}
                  {missing.map((m) => m.name).join(", ")}.
                </p>
                <button type="button" onClick={removeMissing} className="min-h-11 font-medium underline md:min-h-0">
                  Remove from cart
                </button>
              </div>
            )}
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
                      {l.product.pack_size > 1 && (
                        <span className="block text-xs text-muted tabular-nums">{packLabel(l.qty, l.product.pack_size, l.product.unit)}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="block">{inr(roundTo(l.qty * l.product.price))}</span>
                      <span className="block text-xs text-muted">
                        + GST {l.product.gst_rate}% {inr(roundTo((roundTo(l.qty * l.product.price) * l.product.gst_rate) / 100))}
                      </span>
                    </span>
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
                <dt>Grand total <span className="text-xs font-normal text-muted">(estimate)</span></dt>
                <dd>{inr(totals.grand)}</dd>
              </div>
            </dl>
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
              {count > 0 && (cashOnly || overCredit) && (
                <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                  This order will go to admin review
                  {cashOnly ? " (cash-only customer, no credit limit)." : ` (exceeds available credit of ${inr(availableCredit)}).`}
                </p>
              )}
              {existing && (
                <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                  Order already placed:{" "}
                  <Link href={`/sales/orders/${existing.id}`} className="font-medium underline">
                    #{existing.order_no}
                  </Link>
                  . Lines still in the cart were not ordered; place again to send them as a new order.
                </p>
              )}
              {queued && (
                <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                  Saved offline – will sync when back online.
                </p>
              )}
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
