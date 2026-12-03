"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole, type Role } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type ActionResult = { error: string | null; message?: string };

const id = z.uuid();
const ids = z.array(z.uuid()).min(1, "Select at least one order.").max(200, "Too many orders selected.");

/** Store staff pack orders too; every other order action stays admin-only. */
const PACKERS: Role[] = ["admin", "inventory"];

type RpcError = { code?: string; message: string } | null;

/** Our RPCs raise plain exceptions (SQLSTATE P0001) with user-safe text; anything else stays generic. */
function fail(fn: string, error: NonNullable<RpcError>): ActionResult {
  console.error(`${fn} failed`, error);
  if (error.code === "P0001" || error.code === "42501") return { error: error.message };
  return { error: "Something went wrong. Please try again." };
}

async function call(
  fn: string,
  args: Record<string, unknown>,
  orderIds: string[],
  roles: Role[] = ["admin"],
): Promise<ActionResult & { data?: unknown }> {
  await requireRole(...roles);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return fail(fn, error);
  revalidatePath("/admin/orders");
  if (roles.includes("inventory")) revalidatePath("/inventory", "layout");
  for (const o of orderIds) revalidatePath(`/admin/orders/${o}`);
  return { error: null, data };
}

function invalid(r: { error: z.ZodError }): ActionResult {
  return { error: r.error.issues[0]?.message ?? "Invalid input." };
}

export async function confirmOrders(orderIds: string[]): Promise<ActionResult> {
  const p = ids.safeParse(orderIds);
  if (!p.success) return invalid(p);
  for (const o of p.data) {
    const r = await call("confirm_order", { p_order_id: o }, [o]);
    if (r.error) return r;
  }
  return { error: null, message: `${p.data.length} order(s) confirmed.` };
}

export async function startPacking(orderIds: string[]): Promise<ActionResult> {
  const p = ids.safeParse(orderIds);
  if (!p.success) return invalid(p);
  const r = await call("start_packing", { p_order_ids: p.data }, p.data, PACKERS);
  return r.error ? r : { error: null, message: `${p.data.length} order(s) moved to packing.` };
}

const dispatchSchema = z.object({
  ids,
  vehicle: z.string().trim().min(1, "Vehicle number is required.").max(15, "Vehicle number is too long."),
  driver: z.string().trim().min(1, "Driver name is required.").max(80, "Driver name is too long."),
});

export async function dispatchOrders(orderIds: string[], vehicle: string, driver: string): Promise<ActionResult> {
  const p = dispatchSchema.safeParse({ ids: orderIds, vehicle, driver });
  if (!p.success) return invalid(p);
  const r = await call("dispatch_orders", { p_order_ids: p.data.ids, p_vehicle_no: p.data.vehicle, p_driver_name: p.data.driver }, p.data.ids);
  return r.error ? r : { error: null, message: `${p.data.ids.length} order(s) out for delivery.` };
}

const reviewSchema = z.object({ id, action: z.enum(["approve", "reject"]), note: z.string().trim().max(500) });

export async function reviewOrder(orderId: string, action: string, note: string): Promise<ActionResult> {
  const p = reviewSchema.safeParse({ id: orderId, action, note });
  if (!p.success) return invalid(p);
  if (p.data.action === "reject" && !p.data.note) return { error: "Enter a reason to reject." };
  const r = await call("review_order", { p_order_id: p.data.id, p_action: p.data.action, p_note: p.data.note }, [p.data.id]);
  return r.error ? r : { error: null, message: p.data.action === "approve" ? "Order approved." : "Order rejected." };
}

const qtyLines = z.array(z.object({ item_id: z.uuid(), qty: z.number().int().min(0).max(100000) })).min(1).max(500);

export async function updateItems(orderId: string, items: { item_id: string; qty: number }[]): Promise<ActionResult> {
  const p = z.object({ id, items: qtyLines }).safeParse({ id: orderId, items });
  if (!p.success) return invalid(p);
  const r = await call("update_order_items", { p_order_id: p.data.id, p_items: p.data.items }, [p.data.id]);
  return r.error ? r : { error: null, message: "Items updated." };
}

export async function confirmOne(orderId: string): Promise<ActionResult> {
  return confirmOrders([orderId]);
}

export async function startPackingOne(orderId: string): Promise<ActionResult> {
  return startPacking([orderId]);
}

const packSchema = z.object({
  id,
  lines: z.array(z.object({ item_id: z.uuid(), picked_qty: z.number().int().min(0).max(100000) })).max(500),
  boxes: z.number().int().min(1, "Box count must be at least 1.").max(1000),
});

export async function markPacked(orderId: string, lines: { item_id: string; picked_qty: number }[], boxes: number): Promise<ActionResult> {
  const p = packSchema.safeParse({ id: orderId, lines, boxes });
  if (!p.success) return invalid(p);
  const r = await call("mark_packed", { p_order_id: p.data.id, p_lines: p.data.lines, p_box_count: p.data.boxes }, [p.data.id], PACKERS);
  return r.error ? r : { error: null, message: "Marked packed." };
}

const invoiceSchema = z.object({
  id,
  eway: z.string().trim().regex(/^(\d{12})?$/, "E-way bill number must be 12 digits."),
});

export async function createInvoice(orderId: string, eway: string): Promise<ActionResult> {
  const p = invoiceSchema.safeParse({ id: orderId, eway });
  if (!p.success) return invalid(p);
  const r = await call("create_invoice", { p_order_id: p.data.id, p_eway_bill_no: p.data.eway || null }, [p.data.id]);
  return r.error ? r : { error: null, message: `Invoice ${String(r.data)} created.` };
}

export async function dispatchOne(orderId: string, vehicle: string, driver: string): Promise<ActionResult> {
  return dispatchOrders([orderId], vehicle, driver);
}

const deliverSchema = z.object({
  id,
  outcome: z.enum(["delivered", "partial", "failed"]),
  note: z.string().trim().max(500),
  returns: z.array(z.object({ item_id: z.uuid(), qty: z.number().int().min(1).max(100000) })).max(500),
});

export async function markDelivered(
  orderId: string,
  outcome: string,
  note: string,
  returns: { item_id: string; qty: number }[],
): Promise<ActionResult> {
  const p = deliverSchema.safeParse({ id: orderId, outcome, note, returns });
  if (!p.success) return invalid(p);
  if (p.data.outcome !== "delivered" && !p.data.note) return { error: "Enter a reason." };
  if (p.data.outcome === "partial" && p.data.returns.length === 0) return { error: "Enter the returned quantities." };
  const r = await call(
    "mark_delivered",
    { p_order_id: p.data.id, p_outcome: p.data.outcome, p_note: p.data.note, p_returns: p.data.outcome === "partial" ? p.data.returns : null },
    [p.data.id],
  );
  return r.error ? r : { error: null, message: "Delivery recorded." };
}

export async function cancelOrder(orderId: string): Promise<ActionResult> {
  const p = id.safeParse(orderId);
  if (!p.success) return { error: "Invalid order." };
  const r = await call("cancel_order", { p_order_id: p.data }, [p.data]);
  return r.error ? r : { error: null, message: "Order cancelled." };
}
