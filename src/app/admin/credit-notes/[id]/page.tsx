import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { inr } from "@/lib/format";
import { STATES } from "@/lib/gst";
import { PRINT_CSS } from "../../orders/_ui";
import { PrintButton } from "../../orders/PrintButton";
import { getCompany } from "../../orders/data";
import { getCreditNote } from "../data";
import { rupeesInWords } from "../words";

const stateName = (code: string) => `${STATES[code] ?? "Unknown"} (${code})`;
const num2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00+05:30` : d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function Page({ params }: PageProps<"/admin/credit-notes/[id]">) {
  await requireRole("admin");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const [cn, company] = await Promise.all([getCreditNote(id), getCompany()]);
  if (!cn) notFound();

  const inter = cn.is_interstate;
  // Print from the snapshot frozen at issue time; live company data only fills gaps.
  const s = cn.supplier.name != null
    ? { name: cn.supplier.name, address: cn.supplier.address, gstin: cn.supplier.gstin, state_code: cn.supplier.state_code ?? company?.state_code ?? "", phone: cn.supplier.phone }
    : company;
  if (!s) notFound();
  const b = cn.buyer;
  const buyerState = b.state_code ?? s.state_code;

  const hsn = new Map<string, { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const i of cn.items) {
    const k = `${i.hsn}|${i.gst_rate}`;
    const h = hsn.get(k) ?? { hsn: i.hsn ?? "", rate: i.gst_rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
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
        <Link href={`/admin/orders/${cn.order_id}`} className="text-[13px] text-primary hover:underline">← Order {cn.order_no != null ? `#${cn.order_no}` : ""}</Link>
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
            <p className="text-base font-bold tracking-wide">CREDIT NOTE</p>
            <p>Original for recipient</p>
            {cn.status !== "issued" && <p className="font-bold uppercase">{cn.status}</p>}
          </div>
        </header>

        <section className="grid grid-cols-2 border-b border-black/60">
          <div className="border-r border-black/60 p-2">
            <p className="font-semibold">Issued to</p>
            <p className="font-semibold">{b.name ?? "-"}</p>
            {b.contact && <p>{b.contact}</p>}
            {b.address && <p>{b.address}</p>}
            {b.phone && <p>Phone: {b.phone}</p>}
            <p>GSTIN: {b.gstin ?? "Unregistered"}</p>
            <p>State: {stateName(buyerState)}</p>
          </div>
          <dl className="grid grid-cols-[auto_1fr] content-start gap-x-3 p-2">
            <dt>Credit note no.</dt><dd className="font-semibold">{cn.credit_note_no}</dd>
            <dt>Credit note date</dt><dd>{fmtDate(cn.note_date)}</dd>
            <dt>Against invoice</dt><dd>{cn.invoice_no ?? "-"}</dd>
            <dt>Invoice date</dt><dd>{cn.invoice_date ? fmtDate(cn.invoice_date) : "-"}</dd>
            <dt>Order no.</dt><dd>{cn.order_no != null ? `#${cn.order_no}` : "-"}</dd>
            <dt>Place of supply</dt><dd>{stateName(buyerState)}</dd>
            <dt>Reason</dt><dd>Goods returned · {cn.reason}</dd>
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
            {cn.items.map((i, n) => (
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
            <dt>Taxable value</dt><dd className="text-right tabular-nums">{num2(cn.taxable_total)}</dd>
            {inter ? (
              <><dt>IGST</dt><dd className="text-right tabular-nums">{num2(cn.igst_total)}</dd></>
            ) : (
              <><dt>CGST</dt><dd className="text-right tabular-nums">{num2(cn.cgst_total)}</dd><dt>SGST</dt><dd className="text-right tabular-nums">{num2(cn.sgst_total)}</dd></>
            )}
            <dt>Round off</dt><dd className="text-right tabular-nums">{num2(cn.round_off)}</dd>
            <dt className="border-t border-black pt-1 text-[13px] font-bold">Credit total</dt>
            <dd className="border-t border-black pt-1 text-right text-[13px] font-bold tabular-nums">{inr(cn.total)}</dd>
          </dl>
        </div>

        <p className="mt-2 border-y border-black/60 py-1.5"><span className="font-semibold">Amount in words:</span> {rupeesInWords(cn.total)}</p>

        <footer className="mt-6 grid grid-cols-2 gap-4">
          <div className="text-[10px]">
            <p className="font-semibold">Note</p>
            <p>Issued under section 34 of the CGST Act for goods returned against the invoice above. The amount is credited to your account.</p>
          </div>
          <div className="text-right">
            <p>For {s.name}</p>
            <p className="mt-10">Authorised signatory</p>
          </div>
        </footer>
        <p className="mt-4 text-center text-[10px]">This is a computer generated credit note.</p>
      </article>
    </main>
  );
}
