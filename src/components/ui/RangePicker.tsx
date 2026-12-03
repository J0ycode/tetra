"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { RANGE_PRESETS, type RangePreset } from "@/lib/range";
import { cn } from "./cn";

const pill =
  "inline-flex h-7 items-center rounded px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none";

/** Segmented Today / 7D / MTD / Last month / Custom control. Keeps other query params, drops paging. */
export function RangePicker({ preset, from, to }: { preset: RangePreset; from: string; to: string }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  const [custom, setCustom] = useState(preset === "custom");

  const href = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(sp.toString());
    q.delete("page");
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    const s = q.toString();
    return s ? `${pathname}?${s}` : pathname;
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const a = String(f.get("from") ?? "");
    const b = String(f.get("to") ?? "");
    if (a && b) router.push(href({ range: "custom", from: a <= b ? a : b, to: a <= b ? b : a }));
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <nav aria-label="Date range" className="inline-flex rounded-md border border-border bg-surface-muted p-0.5">
        {RANGE_PRESETS.map((p) => {
          const on = !custom && preset === p.value;
          return (
            <Link
              key={p.value}
              href={href({ range: p.value, from: null, to: null })}
              aria-current={on ? "true" : undefined}
              onClick={() => setCustom(false)}
              className={cn(pill, on ? "bg-surface text-fg shadow-[0_1px_2px_rgba(0,0,0,.08)]" : "text-fg-2 hover:text-fg")}
            >
              {p.label}
            </Link>
          );
        })}
        <button
          type="button"
          aria-expanded={custom}
          aria-controls="range-custom"
          onClick={() => setCustom((v) => !v)}
          className={cn(pill, custom ? "bg-surface text-fg shadow-[0_1px_2px_rgba(0,0,0,.08)]" : "text-fg-2 hover:text-fg")}
        >
          Custom
        </button>
      </nav>
      {custom && (
        <form id="range-custom" onSubmit={onSubmit} className="flex items-center gap-1.5">
          <label className="sr-only" htmlFor="range-from">From</label>
          <input id="range-from" name="from" type="date" required defaultValue={from} max={to} className="h-8 rounded-md border border-border bg-surface px-2 text-[13px] tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-ring" />
          <span className="text-xs text-muted" aria-hidden="true">–</span>
          <label className="sr-only" htmlFor="range-to">To</label>
          <input id="range-to" name="to" type="date" required defaultValue={to} className="h-8 rounded-md border border-border bg-surface px-2 text-[13px] tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-ring" />
          <button type="submit" className="h-8 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-fg transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            Apply
          </button>
        </form>
      )}
    </div>
  );
}
