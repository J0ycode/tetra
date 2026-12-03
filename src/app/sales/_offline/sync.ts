import { placeOrder } from "@/app/sales/actions";
import { deleteOutbox, listOutbox, putOutbox, type QueuedOrder } from "./db";

/** True when a thrown error looks like the request never reached the server. */
export function isNetworkError(e: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  return e instanceof TypeError || (e instanceof Error && /fetch|network|load failed/i.test(e.message));
}

export function toFormData(o: Pick<QueuedOrder, "customer_id" | "client_id" | "notes" | "items">) {
  const f = new FormData();
  f.set("customer_id", o.customer_id);
  f.set("client_id", o.client_id);
  f.set("notes", o.notes);
  f.set("items", JSON.stringify(o.items));
  return f;
}

let running: Promise<void> | null = null;

/**
 * Replays queued orders one by one. The same client_id makes a retry idempotent:
 * an "existing" answer means an earlier attempt already went through.
 */
export function syncOutbox(): Promise<void> {
  if (running) return running;
  running = (async () => {
    try {
      if (!navigator.onLine) return;
      const queue = (await listOutbox()).sort((a, b) => a.queuedAt - b.queuedAt);
      for (const order of queue) {
        let res;
        try {
          res = await placeOrder(null, toFormData(order));
        } catch (e) {
          if (isNetworkError(e)) return;
          await putOutbox({ ...order, error: "Could not sync. Will retry." });
          continue;
        }
        if (res?.ok || res?.existing) await deleteOutbox(order.client_id);
        else await putOutbox({ ...order, error: res?.error ?? "Could not place order." });
      }
    } finally {
      running = null;
    }
  })();
  return running;
}
