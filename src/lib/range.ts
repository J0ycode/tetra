import { addDays, istDate, shortDate } from "./format";

export type RangePreset = "today" | "7d" | "mtd" | "lastmonth" | "custom";
export const RANGE_PRESETS: { value: Exclude<RangePreset, "custom">; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7D" },
  { value: "mtd", label: "MTD" },
  { value: "lastmonth", label: "Last month" },
];

/** Inclusive IST calendar dates (YYYY-MM-DD). prev* is the equal-length period immediately before. */
export type DateRange = { preset: RangePreset; from: string; to: string; prevFrom: string; prevTo: string; label: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;

function validDate(v: unknown): v is string {
  return typeof v === "string" && DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
}

function days(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

/** Parses ?range=today|7d|mtd|lastmonth|custom&from=&to= (IST). Defaults to `fallback` (MTD). */
export function parseRange(sp: Record<string, string | string[] | undefined>, fallback: Exclude<RangePreset, "custom"> = "mtd"): DateRange {
  const today = istDate();
  const raw = typeof sp.range === "string" ? sp.range : undefined;
  let preset: RangePreset = raw === "today" || raw === "7d" || raw === "mtd" || raw === "lastmonth" || raw === "custom" ? raw : fallback;
  let from = today;
  let to = today;

  if (preset === "custom") {
    if (validDate(sp.from) && validDate(sp.to) && sp.from <= sp.to && sp.to <= today && days(sp.from, sp.to) <= MAX_DAYS) {
      from = sp.from;
      to = sp.to;
    } else {
      preset = fallback;
    }
  }
  if (preset === "7d") from = addDays(today, -6);
  if (preset === "mtd") from = `${today.slice(0, 8)}01`;
  if (preset === "lastmonth") {
    const firstThis = `${today.slice(0, 8)}01`;
    to = addDays(firstThis, -1);
    from = `${to.slice(0, 8)}01`;
  }

  let prevFrom: string;
  let prevTo: string;
  if (preset === "mtd") {
    // Same days of the previous month, clamped to that month's length.
    const lastPrev = addDays(from, -1);
    prevFrom = `${lastPrev.slice(0, 8)}01`;
    const want = addDays(prevFrom, days(from, to) - 1);
    prevTo = want > lastPrev ? lastPrev : want;
  } else if (preset === "lastmonth") {
    prevTo = addDays(from, -1);
    prevFrom = `${prevTo.slice(0, 8)}01`;
  } else {
    const n = days(from, to);
    prevTo = addDays(from, -1);
    prevFrom = addDays(prevTo, -(n - 1));
  }

  const label =
    preset === "today" ? "Today" :
    preset === "7d" ? "Last 7 days" :
    preset === "mtd" ? "Month to date" :
    from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`;
  return { preset, from, to, prevFrom, prevTo, label: preset === "lastmonth" ? `Last month (${label})` : label };
}

/** Query-string fragment that reproduces a range, e.g. "range=custom&from=..&to=..". */
export function rangeQuery(r: DateRange): string {
  return r.preset === "custom" ? `range=custom&from=${r.from}&to=${r.to}` : `range=${r.preset}`;
}
