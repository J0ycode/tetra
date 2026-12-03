// Amount-in-words helpers (same wording as the tax invoice).
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}

/** Integer to words with Indian grouping (thousand, lakh, crore). */
function words(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  if (crore) parts.push(`${words(crore)} Crore`);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  n %= 1e5;
  const thousand = Math.floor(n / 1000);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  n %= 1000;
  const hundred = Math.floor(n / 100);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  n %= 100;
  if (n) parts.push(`${parts.length ? "and " : ""}${twoDigits(n)}`);
  return parts.join(" ");
}

export function rupeesInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  return `Indian Rupees ${words(rupees)}${paise ? ` and ${twoDigits(paise)} Paise` : ""} Only`;
}
