import Link from "next/link";
import { AlertTriangle, ArrowDownToLine, Boxes, ClipboardList, PackageOpen, Search } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/Badge";
import { LinkButton } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Page";
import { Input, Select } from "@/components/ui/Field";
import { cn } from "@/components/ui/cn";
import { age, inr0, inrCompact, istDateTime, num } from "@/lib/format";
import { getCategories, getOverview, getStock, type StockFilters, type StockStatus } from "../_lib/data";

const th = "px-4 py-2 text-left text-xs font-medium text-fg-2 md:px-5";
const thNum = "px-4 py-2 text-right text-xs font-medium text-fg-2 md:px-5";
const td = "px-4 py-2.5 md:px-5";
const tdNum = "px-4 py-2.5 text-right tabular-nums md:px-5";
const rowHover = "transition-colors duration-150 hover:bg-surface-muted motion-reduce:transition-none";
const linkCls = "rounded-sm text-[13px] font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2";

const statusTone: Record<StockStatus, Tone> = { ok: "success", low: "warning", out: "danger" };
const statusText: Record<StockStatus, string> = { ok: "In stock", low: "Low", out: "Out" };

export function StockStatusBadge({ status }: { status: StockStatus }) {
  return <Badge tone={statusTone[status]}>{statusText[status]}</Badge>;
}

function Tile({ label, value, sub, href, title, tone }: { label: string; value: string; sub?: string; href?: string; title?: string; tone?: "danger" | "warning" }) {
  const body = (
    <>
      <p className="text-[13px] text-fg-2">{label}</p>
      <p
        title={title}
        className={cn("mt-1 text-xl font-semibold tracking-tight tabular-nums md:text-[22px]", tone === "danger" ? "text-danger" : tone === "warning" ? "text-[#A82C00] dark:text-[#F8C77A]" : "text-fg")}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </>
  );
  const base = "block rounded-lg border border-border bg-surface px-4 py-3";
  return href ? (
    <Link href={href} className={cn(base, "transition-colors duration-150 hover:border-primary/40 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none")}>
      {body}
    </Link>
  ) : (
    <div className={base}>{body}</div>
  );
}

export async function KpiTiles() {
  const { kpis: k } = await getOverview();
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Tile label="Total SKUs" value={num(k.total_skus)} sub={`${num(k.active_skus)} active`} href="/inventory#stock" />
      <Tile label="Out of stock" value={num(k.out_of_stock)} sub="Active SKUs, none available" href="/inventory?status=out#stock" tone={k.out_of_stock ? "danger" : undefined} />
      <Tile label="Low stock" value={num(k.low_stock)} sub="At or below reorder level" href="/inventory?status=low#stock" tone={k.low_stock ? "warning" : undefined} />
      <Tile label="Stock value" value={inrCompact(k.stock_value)} title={inr0(k.stock_value)} sub="On hand × list price" />
      <Tile label="Units on hand" value={num(k.on_hand)} />
      <Tile label="Units reserved" value={num(k.reserved)} sub="Held for open orders" />
      <Tile label="Available units" value={num(k.available)} sub="On hand − reserved" />
      <Tile label="Active SKUs" value={num(k.active_skus)} sub={`of ${num(k.total_skus)}`} />
    </div>
  );
}

export async function DemandSection() {
  const { demand } = await getOverview();
  const short = demand.filter((d) => d.shortfall > 0).length;
  return (
    <Card>
      <CardHeader title="Demand to fulfil" description={short ? `${short} product${short > 1 ? "s" : ""} short of open-order demand` : "Units committed to open orders vs on hand"} />
      {demand.length === 0 ? (
        <div className="p-4 md:p-5">
          <EmptyState icon={ClipboardList} title="No open demand" description="Placed and confirmed orders will appear here." />
        </div>
      ) : (
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-border">
                <th className={th}>Product</th>
                <th className={thNum}>Ordered</th>
                <th className={thNum}>On hand</th>
                <th className={thNum}>Short</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {demand.map((d) => (
                <tr key={d.id} className={cn(rowHover, d.shortfall > 0 && "bg-[#FFE7F2]/40 dark:bg-[#B3093C]/10")}>
                  <td className={cn(td, "max-w-0")}>
                    <Link href={`/products/${d.id}`} className="block truncate font-medium text-fg hover:underline" title={d.name}>
                      {d.name}
                    </Link>
                    <span className="text-xs text-muted">
                      {d.sku} · {d.orders} order{d.orders > 1 ? "s" : ""}
                    </span>
                  </td>
                  <td className={tdNum}>{num(d.demand)}</td>
                  <td className={tdNum}>{num(d.on_hand)}</td>
                  <td className={cn(tdNum, d.shortfall > 0 ? "font-semibold text-danger" : "text-muted")}>{d.shortfall > 0 ? num(d.shortfall) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export async function PackingSection() {
  const { packing } = await getOverview();
  return (
    <Card>
      <CardHeader
        title="Waiting to be packed"
        description={`${packing.length} order${packing.length === 1 ? "" : "s"} confirmed or in packing`}
        actions={
          <Link href="/inventory/packing" className={linkCls}>
            Open packing
          </Link>
        }
      />
      {packing.length === 0 ? (
        <div className="p-4 md:p-5">
          <EmptyState icon={PackageOpen} title="Packing queue is clear" description="Confirmed orders will show up here." />
        </div>
      ) : (
        <ul className="max-h-96 divide-y divide-border overflow-auto">
          {packing.map((o) => (
            <li key={o.id}>
              <Link href="/inventory/packing" className={cn("flex items-center gap-3 px-4 py-2.5 text-sm md:px-5", rowHover)}>
              <span className="w-14 shrink-0 font-medium tabular-nums text-fg">#{o.order_no}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-fg" title={o.shop_name}>
                  {o.shop_name}
                </span>
                <span className="text-xs text-muted tabular-nums">
                  {o.lines} item{o.lines === 1 ? "" : "s"} · {num(o.units)} units
                </span>
              </span>
              <Badge tone={o.status === "packing" ? "info" : "neutral"}>{o.status === "packing" ? "Packing" : "Confirmed"}</Badge>
              <span className="w-10 shrink-0 text-right text-xs text-muted tabular-nums" title={istDateTime(o.created_at)}>
                {age(o.created_at)}
              </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export async function ReorderSection() {
  const { reorder } = await getOverview();
  return (
    <Card>
      <CardHeader title="Reorder list" description="Sorted by shortfall against reorder level" />
      {reorder.length === 0 ? (
        <div className="p-4 md:p-5">
          <EmptyState icon={Boxes} title="Nothing to reorder" description="All active products are above their reorder level." />
        </div>
      ) : (
        <ul className="max-h-96 divide-y divide-border overflow-auto">
          {reorder.map((r) => (
            <li key={r.id}>
              <Link href={`/products/${r.id}`} className={cn("flex items-center gap-3 px-4 py-2.5 text-sm md:px-5", rowHover)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-fg" title={r.name}>
                    {r.name}
                  </span>
                  <span className="text-xs text-muted tabular-nums">
                    {r.sku} · {num(r.available)} available / {num(r.reorder_level)} level
                  </span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <span className={cn("font-semibold", r.available <= 0 ? "text-danger" : "text-fg")}>{num(Math.max(r.shortfall, 0))}</span>
                  <span className="block text-xs text-muted">short</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const moveTone: Record<string, Tone> = { purchase: "success", return: "teal", reserve: "info", release: "neutral", dispatch: "violet", adjust: "warning" };

export async function MovementsSection() {
  const { movements } = await getOverview();
  return (
    <Card>
      <CardHeader title="Recent stock movements" description="Last 20 entries" />
      {movements.length === 0 ? (
        <div className="p-4 md:p-5">
          <EmptyState icon={ArrowDownToLine} title="No movements yet" description="Receive stock or adjust a product to start the log." />
        </div>
      ) : (
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-border">
                <th className={th}>Time (IST)</th>
                <th className={th}>Type</th>
                <th className={th}>Product</th>
                <th className={thNum}>Qty</th>
                <th className={cn(th, "hidden md:table-cell")}>Ref</th>
                <th className={cn(th, "hidden md:table-cell")}>By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {movements.map((m) => (
                <tr key={m.id} className={rowHover}>
                  <td className={cn(td, "whitespace-nowrap text-fg-2 tabular-nums")}>{istDateTime(m.created_at)}</td>
                  <td className={td}>
                    <Badge tone={moveTone[m.type] ?? "neutral"}>{m.type[0].toUpperCase() + m.type.slice(1)}</Badge>
                  </td>
                  <td className={cn(td, "max-w-0 w-full")}>
                    <Link href={`/products/${m.product_id}`} className="block truncate text-fg hover:underline" title={m.name}>
                      {m.name}
                    </Link>
                  </td>
                  <td className={cn(tdNum, "font-medium", m.qty > 0 ? "text-success" : m.qty < 0 ? "text-danger" : "")}>
                    {m.qty > 0 ? "+" : ""}
                    {num(m.qty)}
                  </td>
                  <td className={cn(td, "hidden max-w-40 truncate text-fg-2 md:table-cell")} title={m.reason ?? undefined}>
                    {m.ref_type ?? m.reason ?? "—"}
                  </td>
                  <td className={cn(td, "hidden whitespace-nowrap text-fg-2 md:table-cell")}>{m.user_name ?? "System"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export async function CategorySection() {
  const { categories } = await getOverview();
  return (
    <Card>
      <CardHeader title="By category" />
      {categories.length === 0 ? (
        <div className="p-4 md:p-5">
          <EmptyState icon={Boxes} title="No categories" />
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className={th}>Category</th>
              <th className={thNum}>SKUs</th>
              <th className={thNum}>Units</th>
              <th className={thNum}>Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {categories.map((c) => (
              <tr key={c.category} className={rowHover}>
                <td className={cn(td, "max-w-0 w-full truncate text-fg")} title={c.category}>
                  {c.category}
                </td>
                <td className={tdNum}>{num(c.skus)}</td>
                <td className={tdNum}>{num(c.units)}</td>
                <td className={tdNum} title={inr0(c.value)}>
                  {inrCompact(c.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function qs(f: StockFilters) {
  const p = new URLSearchParams();
  if (f.category) p.set("category", f.category);
  if (f.status) p.set("status", f.status);
  if (f.q) p.set("q", f.q);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export async function StockSection({ filters }: { filters: StockFilters }) {
  const [rows, categories] = await Promise.all([getStock(filters), getCategories()]);
  const filtered = Boolean(filters.category || filters.status || filters.q);
  return (
    <Card id="stock" className="scroll-mt-4">
      <CardHeader
        title="Stock"
        description={`${num(rows.length)} product${rows.length === 1 ? "" : "s"}${filtered ? " match filters" : ""}`}
        actions={
          <a href={`/inventory/stock.csv${qs(filters)}`} className={linkCls} download>
            Export CSV
          </a>
        }
      />
      <form action="/inventory#stock" className="flex flex-wrap items-end gap-2 border-b border-border px-4 py-3 md:px-5" role="search">
        <label className="min-w-48 flex-1">
          <span className="sr-only">Search by name or SKU</span>
          <span className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input name="q" defaultValue={filters.q} placeholder="Search name or SKU" className="pl-8" />
          </span>
        </label>
        <label>
          <span className="sr-only">Category</span>
          <Select name="category" defaultValue={filters.category ?? ""}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </label>
        <label>
          <span className="sr-only">Status</span>
          <Select name="status" defaultValue={filters.status ?? ""}>
            <option value="">All statuses</option>
            <option value="ok">In stock</option>
            <option value="low">Low</option>
            <option value="out">Out</option>
          </Select>
        </label>
        <button type="submit" className="h-9 rounded-md border border-border bg-surface px-3 text-sm font-medium text-fg transition-colors duration-150 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none">
          Apply
        </button>
        {filtered && (
          <Link href="/inventory#stock" className={cn(linkCls, "self-center px-1")}>
            Clear
          </Link>
        )}
      </form>
      {rows.length === 0 ? (
        <div className="p-4 md:p-5">
          {filtered ? (
            <EmptyState icon={Search} title="No products match" description="Try a different search or clear the filters." />
          ) : (
            <EmptyState icon={AlertTriangle} title="No products yet" description="Add your first product to start tracking stock." action={<LinkButton href="/products">Add product</LinkButton>} />
          )}
        </div>
      ) : (
        <>
          <div className="hidden max-h-[36rem] overflow-auto md:block">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-surface">
                <tr className="border-b border-border">
                  <th className={th}>SKU</th>
                  <th className={th}>Product</th>
                  <th className={th}>Category</th>
                  <th className={thNum}>On hand</th>
                  <th className={thNum}>Reserved</th>
                  <th className={thNum}>Available</th>
                  <th className={thNum}>Reorder</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className={cn(rowHover, !r.active && "opacity-60")}>
                    <td className={cn(td, "whitespace-nowrap font-mono text-xs text-fg-2")}>{r.sku}</td>
                    <td className={cn(td, "max-w-0 w-full")}>
                      <Link href={`/products/${r.id}`} className="block truncate font-medium text-fg hover:underline" title={r.name}>
                        {r.name}
                      </Link>
                    </td>
                    <td className={cn(td, "max-w-40 truncate text-fg-2")} title={r.category}>
                      {r.category}
                    </td>
                    <td className={tdNum}>{num(r.on_hand)}</td>
                    <td className={cn(tdNum, "text-fg-2")}>{num(r.reserved)}</td>
                    <td className={cn(tdNum, "font-medium")}>{num(r.available)}</td>
                    <td className={cn(tdNum, "text-fg-2")}>{num(r.reorder_level)}</td>
                    <td className={td}>
                      <StockStatusBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-border md:hidden">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/products/${r.id}`} className={cn("block px-4 py-3", rowHover, !r.active && "opacity-60")}>
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg" title={r.name}>
                      {r.name}
                    </span>
                    <StockStatusBadge status={r.status} />
                  </span>
                  <span className="mt-0.5 flex justify-between gap-2 text-xs text-muted tabular-nums">
                    <span className="truncate">
                      {r.sku} · {r.category}
                    </span>
                    <span className="shrink-0">
                      {num(r.available)} avail · {num(r.on_hand)} on hand
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
