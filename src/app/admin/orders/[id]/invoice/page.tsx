import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { inr } from "@/lib/format";
import { STATES } from "@/lib/gst";
import { INVOICED_OR_LATER } from "../../_shared";
import { PRINT_CSS } from "../../_ui";
import { PrintButton } from "../../PrintButton";
import { getCompany, getOrder } from "../../data";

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

function rupeesInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  return `Indian Rupees ${words(rupees)}${paise ? ` and ${twoDigits(paise)} Paise` : ""} Only`;
}

const stateName = (code: string) => `${STATES[code] ?? "Unknown"} (${code})`;
const num2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default async function Page({ params }: PageProps<"/admin/orders/[id]/invoice">) {
  await requireRole("admin");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const [order, company] = await Promise.all([getOrder(id), getCompany()]);
  if (!order || !order.invoice || !INVOICED_OR_LATER.includes(order.status)) notFound();

  const inv = order.invoice;
  const inter = order.is_interstate;
  // Print from the snapshot frozen at invoice time; live master data only fills gaps.
  const c = {
    shop_name: inv.buyer_name ?? order.customer.shop_name,
    contact_name: inv.buyer_name != null ? inv.buyer_contact : order.customer.contact_name,
    address: inv.buyer_name != null ? inv.buyer_address : order.customer.address,
    phone: inv.buyer_name != null ? inv.buyer_phone : order.customer.phone,
    gstin: inv.buyer_name != null ? inv.buyer_gstin : order.customer.gstin,
    state_code: inv.buyer_state_code ?? order.customer.state_code,
    credit_days: order.customer.credit_days,
  };
  const s = inv.supplier_name != null
    ? { name: inv.supplier_name, address: inv.supplier_address, gstin: inv.supplier_gstin, state_code: inv.supplier_state_code ?? company?.state_code ?? "", phone: inv.supplier_phone }
    : company;
  if (!s) notFound();
  const invDate = new Date(inv.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const due = new Date(new Date(inv.created_at).getTime() + c.credit_days * 86400000).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

  const hsn = new Map<string, { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const i of order.items) {
    const k = `${i.hsn}|${i.gst_rate}`;
    const h = hsn.get(k) ?? { hsn: i.hsn, rate: i.gst_rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    h.taxable += i.taxable; h.cgst += i.cgst; h.sgst += i.sgst; h.igst += i.igst;
    hsn.set(k, h);
  }
  const th = "border border-black/60 px-1.5 py-1 font-semibold text-left";
  const td = "border border-black/60 px-1.5 py-1 align-top";
  const tdn = `${td} text-right tabular-nums`;

  return (
    <main className="min-h-screen bg-[#F6F8FA] py-6 print:bg-white print:py-0">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-4">
        <Link href={`/admin/orders/${order.id}`} className="text-[13px] text-primary hover:underline">← Order #{order.order_no}</Link>
        <PrintButton />
      </div>
      <article className="print-sheet mx-auto max-w-[210mm] bg-white p-[10mm] text-[11px] leading-snug text-black shadow-sm">
        <header className="flex items-start justify-between gap-4 border-b-2 border-black pb-2">
          <div>
            <h1 className="text-lg font-bold">{s.name}</h1>
            {s.address && <p>{s.address}</p>}
            <p>GSTIN: {s.gstin ?? "-"} · State: {stateName(s.state_code)}</p>
            {s.phone && <p>Phone: {s.phone}</p>}
          </div>
          <div className="text-right">
            <p className="text-base font-bold tracking-wide">TAX INVOICE</p>
            <p>Original for recipient</p>
          </div>
        </header>

        <section className="grid grid-cols-2 border-b border-black/60">
          <div className="border-r border-black/60 p-2">
            <p className="font-semibold">Bill to / Ship to</p>
            <p className="font-semibold">{c.shop_name}</p>
            {c.contact_name && <p>{c.contact_name}</p>}
            {c.address && <p>{c.address}</p>}
            {c.phone && <p>Phone: {c.phone}</p>}
            <p>GSTIN: {c.gstin ?? "Unregistered"}</p>
            <p>State: {stateName(c.state_code)}</p>
          </div>
          <dl className="grid grid-cols-[auto_1fr] content-start gap-x-3 p-2">
            <dt>Invoice no.</dt><dd className="font-semibold">{inv.invoice_no}</dd>
            <dt>Invoice date</dt><dd>{invDate}</dd>
            <dt>Order no.</dt><dd>#{order.order_no}</dd>
            <dt>Place of supply</dt><dd>{stateName(c.state_code)}</dd>
            <dt>E-way bill no.</dt><dd>{inv.eway_bill_no ?? "-"}</dd>
            <dt>Vehicle no.</dt><dd>{inv.vehicle_no ?? order.vehicle_no ?? "-"}</dd>
            <dt>Due date</dt><dd>{due}</dd>
          </dl>
        </section>

        <table className="mt-2 w-full border-collapse">
          <thead>
            <tr>
              <th className={th}>#</th>
              <th className={th}>Description</th>
              <th className={th}>HSN</th>
              <th className={`${th} text-right`}>Qty</th>
              <th className={`${th} text-right`}>Rate</th>
              <th className={`${th} text-right`}>Taxable</th>
              {inter ? (
                <><th className={`${th} text-right`}>IGST %</th><th className={`${th} text-right`}>IGST</th></>
              ) : (
                <><th className={`${th} text-right`}>CGST %</th><th className={`${th} text-right`}>CGST</th><th className={`${th} text-right`}>SGST %</th><th className={`${th} text-right`}>SGST</th></>
              )}
              <th className={`${th} text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((i, n) => (
              <tr key={i.id}>
                <td className={td}>{n + 1}</td>
                <td className={td}>{i.name}<br /><span className="text-[10px]">{i.sku}</span></td>
                <td className={td}>{i.hsn}</td>
                <td className={tdn}>{i.qty} {i.unit}</td>
                <td className={tdn}>{num2(i.rate)}</td>
                <td className={tdn}>{num2(i.taxable)}</td>
                {inter ? (
                  <><td className={tdn}>{i.gst_rate}</td><td className={tdn}>{num2(i.igst)}</td></>
                ) : (
                  <><td className={tdn}>{i.gst_rate / 2}</td><td className={tdn}>{num2(i.cgst)}</td><td className={tdn}>{i.gst_rate / 2}</td><td className={tdn}>{num2(i.sgst)}</td></>
                )}
                <td className={tdn}>{num2(i.taxable + i.cgst + i.sgst + i.igst)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-2 grid grid-cols-[1fr_auto] gap-4">
          <table className="w-full border-collapse self-start">
            <caption className="py-1 text-left font-semibold">HSN summary</caption>
            <thead>
              <tr>
                <th className={th}>HSN</th>
                <th className={`${th} text-right`}>Rate %</th>
                <th className={`${th} text-right`}>Taxable</th>
                {inter ? <th className={`${th} text-right`}>IGST</th> : <><th className={`${th} text-right`}>CGST</th><th className={`${th} text-right`}>SGST</th></>}
                <th className={`${th} text-right`}>Total tax</th>
              </tr>
            </thead>
            <tbody>
              {[...hsn.values()].map((h) => (
                <tr key={`${h.hsn}-${h.rate}`}>
                  <td className={td}>{h.hsn}</td>
                  <td className={tdn}>{h.rate}</td>
                  <td className={tdn}>{num2(h.taxable)}</td>
                  {inter ? <td className={tdn}>{num2(h.igst)}</td> : <><td className={tdn}>{num2(h.cgst)}</td><td className={tdn}>{num2(h.sgst)}</td></>}
                  <td className={tdn}>{num2(h.cgst + h.sgst + h.igst)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="grid min-w-56 grid-cols-2 content-start gap-y-0.5 self-start border border-black/60 p-2">
            <dt>Taxable value</dt><dd className="text-right tabular-nums">{num2(order.taxable_total)}</dd>
            {inter ? (
              <><dt>IGST</dt><dd className="text-right tabular-nums">{num2(order.igst_total)}</dd></>
            ) : (
              <><dt>CGST</dt><dd className="text-right tabular-nums">{num2(order.cgst_total)}</dd><dt>SGST</dt><dd className="text-right tabular-nums">{num2(order.sgst_total)}</dd></>
            )}
            <dt>Round off</dt><dd className="text-right tabular-nums">{num2(order.round_off)}</dd>
            <dt className="border-t border-black pt-1 text-[13px] font-bold">Grand total</dt>
            <dd className="border-t border-black pt-1 text-right text-[13px] font-bold tabular-nums">{inr(order.grand_total)}</dd>
          </dl>
        </div>

        <p className="mt-2 border-y border-black/60 py-1.5"><span className="font-semibold">Amount in words:</span> {rupeesInWords(order.grand_total)}</p>

        <footer className="mt-6 grid grid-cols-2 gap-4">
          <div className="text-[10px]">
            <p className="font-semibold">Terms</p>
            <p>Payment due by {due}. Goods once sold are subject to return policy; corrections only by credit note.</p>
          </div>
          <div className="text-right">
            <p>For {s.name}</p>
            <p className="mt-10">Authorised signatory</p>
          </div>
        </footer>
        <p className="mt-4 text-center text-[10px]">This is a computer generated invoice.</p>
      </article>
    </main>
  );
}
