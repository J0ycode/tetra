import type { ReactNode } from "react";
import { cn } from "./cn";

export type Column<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "left" | "right";
  /** Hide this column inside the mobile row (e.g. when it is already the card title). */
  hideOnMobile?: boolean;
  className?: string;
};

/** Table on md+, two-line list rows below md. `mobileTitle` renders the row heading. */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  mobileTitle,
  caption,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  mobileTitle?: (row: T) => ReactNode;
  caption?: string;
}) {
  const mobileCols = columns.filter((c) => !c.hideOnMobile);
  const mobileRight = mobileCols.filter((c) => c.align === "right");
  const mobileLeft = mobileCols.filter((c) => c.align !== "right");
  return (
    <>
      <div className="hidden overflow-x-auto border-y border-border md:block">
        <table className="w-full text-[13px]">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="text-xs text-fg-2">
            <tr className="border-b border-border">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cn("h-9 px-3 font-medium first:pl-2 last:pr-2", c.align === "right" ? "text-right" : "text-left")}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={rowKey(r)} className="transition-colors hover:bg-surface-muted">
                {columns.map((c) => (
                  <td key={c.key} className={cn("h-11 px-3 align-middle text-fg first:pl-2 last:pr-2", c.align === "right" && "text-right tabular-nums", c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-border border-y border-border md:hidden" aria-label={caption}>
        {rows.map((r) => (
          <li key={rowKey(r)} className="flex items-start justify-between gap-3 py-3">
            <div className="min-w-0 flex-1">
              {mobileTitle && <div className="truncate text-sm font-medium text-fg">{mobileTitle(r)}</div>}
              <dl className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-fg-2">
                {mobileLeft.map((c) => (
                  <div key={c.key} className="min-w-0">
                    <dt className="sr-only">{c.header}</dt>
                    <dd>{c.cell(r)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {mobileRight.length > 0 && (
              <dl className="shrink-0 space-y-1 text-right text-sm tabular-nums">
                {mobileRight.map((c) => (
                  <div key={c.key}>
                    <dt className="sr-only">{c.header}</dt>
                    <dd>{c.cell(r)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
