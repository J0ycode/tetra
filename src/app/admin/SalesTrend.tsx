import { inr, inrCompact, shortDate } from "@/lib/format";

type Point = { date: string; sales: number; orders: number };

/** "Nice" axis maximum: 1, 2, 2.5 or 5 × 10^n at or above `v`. */
function niceMax(v: number): number {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/**
 * Daily sales column chart. Bars and gridlines are SVG; text sits in HTML so it never stretches.
 * Each day is a focusable list item with a tooltip, and the same data is exposed as a screen-reader table.
 */
export function SalesTrend({ points }: { points: Point[] }) {
  const max = niceMax(Math.max(...points.map((p) => p.sales), 0));
  const ticks = [max, max / 2, 0];
  const total = points.reduce((s, p) => s + p.sales, 0);
  const best = points.reduce<Point | null>((b, p) => (!b || p.sales > b.sales ? p : b), null);
  const labelEvery = points.length > 16 ? Math.ceil(points.length / 8) : points.length > 10 ? 2 : 1;
  const W = points.length * 10;

  return (
    <figure className="m-0">
      <figcaption className="sr-only">
        Daily sales from {shortDate(points[0].date)} to {shortDate(points[points.length - 1].date)}. Total {inr(total)}.
        {best && best.sales > 0 && ` Best day ${shortDate(best.date)} with ${inr(best.sales)}.`}
      </figcaption>
      <div className="flex gap-2">
        <div className="relative w-12 shrink-0 text-right text-[11px] text-muted tabular-nums" aria-hidden="true">
          {ticks.map((t, i) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}>
              {inrCompact(t)}
            </span>
          ))}
        </div>
        <div className="relative h-44 flex-1 md:h-52">
          <svg viewBox={`0 0 ${W} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
            {ticks.map((t) => (
              <line key={t} x1="0" x2={W} y1={100 - (t / max) * 100} y2={100 - (t / max) * 100} className="stroke-border" strokeWidth="1" vectorEffect="non-scaling-stroke" strokeDasharray={t === 0 ? undefined : "3 3"} />
            ))}
            {points.map((p, i) => {
              const h = (p.sales / max) * 100;
              return <rect key={p.date} x={i * 10 + 2} width="6" y={100 - h} height={h} rx="0.8" className="fill-primary" />;
            })}
          </svg>
          <ol className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}>
            {points.map((p) => (
              <li
                key={p.date}
                tabIndex={0}
                aria-label={`${shortDate(p.date)}: ${inr(p.sales)}, ${p.orders} ${p.orders === 1 ? "order" : "orders"}`}
                className="group relative rounded-sm outline-none hover:bg-primary/5 focus-visible:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 rounded-md border border-border bg-surface px-2 py-1.5 text-xs whitespace-nowrap opacity-0 shadow-[0_4px_12px_rgba(0,0,0,.12)] transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
                >
                  <span className="block text-muted">{shortDate(p.date)}</span>
                  <span className="block font-semibold tabular-nums text-fg">{inr(p.sales)}</span>
                  <span className="block text-muted tabular-nums">{p.orders} {p.orders === 1 ? "order" : "orders"}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="ml-14 grid pt-1.5 text-[11px] text-muted tabular-nums" style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }} aria-hidden="true">
        {points.map((p, i) => (
          <span key={p.date} className="truncate text-center">{(points.length - 1 - i) % labelEvery === 0 ? shortDate(p.date) : ""}</span>
        ))}
      </div>
    </figure>
  );
}
