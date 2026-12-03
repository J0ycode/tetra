const IST_OFFSET_MS = 330 * 60 * 1000;

const inrFmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const numFmt = new Intl.NumberFormat("en-IN");

/** ₹1,23,456.00 (Indian digit grouping). */
export const inr = (n: number) => inrFmt.format(n);

/** ₹1,23,456 without paise. */
export const inr0 = (n: number) => inrWhole.format(n);

/** 1,23,456 */
export const num = (n: number) => numFmt.format(n);

/** Compact rupees for tiles: ₹950, ₹12.5K, ₹1.2L, ₹3.4Cr. */
export function inrCompact(n: number): string {
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  const trim = (v: number) => (v >= 100 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, ""));
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5)}L`;
  if (a >= 1e3) return `${sign}₹${trim(a / 1e3)}K`;
  return `${sign}₹${a.toFixed(0)}`;
}

/** Percent change from prev to cur; null when there is no prior value to compare with. */
export function pctDelta(cur: number, prev: number): number | null {
  if (!prev) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

/** IST calendar date (YYYY-MM-DD) for an instant. */
export function istDate(d: Date | string | number = Date.now()): string {
  return new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC ISO instant for 00:00 IST on a YYYY-MM-DD date. */
export function istStartOf(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - IST_OFFSET_MS).toISOString();
}

/** Adds days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const t = Date.parse(`${date}T00:00:00Z`) + days * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

/** "03 Dec" style label for a YYYY-MM-DD date. */
export function shortDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });
}

/** "03 Dec, 14:05" in IST for an instant. */
export function istDateTime(d: Date | string): string {
  return new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
}

/** "14:05" in IST. */
export function istTime(d: Date | string | number = Date.now()): string {
  return new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
}

/** Human age such as "45m", "5h", "3d". */
export function age(from: Date | string, now = Date.now()): string {
  const mins = Math.max(0, Math.floor((now - new Date(from).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}
