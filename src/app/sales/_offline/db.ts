import type { CatalogProduct } from "@/app/sales/order/new/OrderBuilder";

/** Minimal IndexedDB wrapper for the salesman's offline snapshot and order outbox. */

const DB = "tetra-offline";
const VERSION = 1;
const KV = "kv";
const OUTBOX = "outbox";
export const OUTBOX_EVENT = "tetra-outbox";

export type SnapshotCustomer = {
  id: string;
  shop_name: string;
  phone: string | null;
  state_code: string;
  credit_limit?: number;
  outstanding?: number;
  available_credit?: number;
};

export type CatalogSnapshot = {
  savedAt: number;
  companyState: string;
  categories: { id: string; name: string }[];
  products: CatalogProduct[];
};

export type QueuedOrder = {
  client_id: string;
  customer_id: string;
  shop_name: string;
  items: { product_id: string; qty: number }[];
  notes: string;
  queuedAt: number;
  error?: string;
};

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
        if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX, { keyPath: "client_id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
    });
  }
  return dbPromise;
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const kvGet = <T>(key: string) => run<T | undefined>(KV, "readonly", (s) => s.get(key));
export const kvSet = (key: string, value: unknown) => run<IDBValidKey>(KV, "readwrite", (s) => s.put(value, key));

/** Merges customers into the stored list, keyed by id, so partial searches add up. */
export async function saveCustomers(list: SnapshotCustomer[]) {
  const prev = (await kvGet<SnapshotCustomer[]>("customers")) ?? [];
  const byId = new Map(prev.map((c) => [c.id, c]));
  for (const c of list) byId.set(c.id, { ...byId.get(c.id), ...c });
  await kvSet("customers", [...byId.values()].sort((a, b) => a.shop_name.localeCompare(b.shop_name)));
}

function notify() {
  window.dispatchEvent(new Event(OUTBOX_EVENT));
}

export const listOutbox = () => run<QueuedOrder[]>(OUTBOX, "readonly", (s) => s.getAll());

export async function putOutbox(order: QueuedOrder) {
  await run(OUTBOX, "readwrite", (s) => s.put(order));
  notify();
}

export async function deleteOutbox(clientId: string) {
  await run(OUTBOX, "readwrite", (s) => s.delete(clientId));
  notify();
}
