export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28] as const;

export const STATES: Record<string, string> = {
  "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman & Nicobar", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
};

export const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);

/** Round half away from zero to `dp` places, matching Postgres numeric round(). */
export function roundTo(n: number, dp = 2): number {
  const f = 10 ** dp;
  return (Math.sign(n) * Math.round(Math.abs(n) * f + 1e-8)) / f;
}

export type GstLine = { qty: number; price: number; gst_rate: number };
export type GstTotals = {
  taxable: number; cgst: number; sgst: number; igst: number; roundOff: number; grand: number;
};

/** Mirrors place_order() in 0003_orders.sql. Preview only; the server recomputes. */
export function calcGst(lines: GstLine[], interstate: boolean): GstTotals {
  let taxable = 0, half = 0, igst = 0;
  for (const l of lines) {
    const t = roundTo(l.qty * l.price);
    taxable += t;
    if (interstate) igst += roundTo((t * l.gst_rate) / 100);
    else half += roundTo((t * l.gst_rate) / 200);
  }
  taxable = roundTo(taxable); half = roundTo(half); igst = roundTo(igst);
  const total = roundTo(taxable + 2 * half + igst);
  const grand = Math.round(total);
  return { taxable, cgst: half, sgst: half, igst, roundOff: roundTo(grand - total), grand };
}
