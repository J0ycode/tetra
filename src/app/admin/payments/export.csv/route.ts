import { getProfile } from "@/lib/auth";
import { csvResponse, toCsv } from "@/lib/csv";
import { istDateTime } from "@/lib/format";
import { PAY_STATUS, receiptLabel } from "@/app/sales/collections/status";
import { MODE_LABEL } from "../../ui";
import { getPayments, parsePaymentFilters } from "../data";

export async function GET(req: Request) {
  const profile = await getProfile();
  if (!profile?.active || profile.role !== "admin") return new Response("Forbidden", { status: 403 });

  const f = parsePaymentFilters(Object.fromEntries(new URL(req.url).searchParams));
  const data = await getPayments(f, 10000);
  if (!data) return new Response("Could not export payments", { status: 500 });

  const body = toCsv(data.rows, [
    { header: "Receipt", value: (r) => receiptLabel(r.receipt_no) },
    { header: "Status", value: (r) => PAY_STATUS[r.status]?.label ?? r.status },
    { header: "Received (IST)", value: (r) => istDateTime(r.received_at) },
    { header: "Customer", value: (r) => r.shop },
    { header: "Amount (INR)", value: (r) => Number(r.amount).toFixed(2) },
    { header: "Mode", value: (r) => MODE_LABEL[r.mode] ?? r.mode },
    { header: "Reference", value: (r) => r.reference },
    { header: "Received by", value: (r) => r.received_by },
    { header: "Voided (IST)", value: (r) => (r.voided_at ? istDateTime(r.voided_at) : "") },
    { header: "Void reason", value: (r) => r.void_reason ?? "" },
  ]);
  return csvResponse(body, `payments-${f.range.from}-${f.range.to}.csv`);
}
