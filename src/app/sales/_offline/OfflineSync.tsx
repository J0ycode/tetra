"use client";

import { useEffect, useState } from "react";
import { CloudOff, RefreshCw, Trash2 } from "lucide-react";
import { deleteOutbox, listOutbox, OUTBOX_EVENT, type QueuedOrder } from "./db";
import { syncOutbox } from "./sync";

/** Registers the service worker, replays the order outbox, and shows a pending-sync badge. */
export function OfflineSync() {
  const [queue, setQueue] = useState<QueuedOrder[]>([]);
  const [open, setOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((e) => console.error("SW registration failed", e));
    }
    const refresh = () => listOutbox().then(setQueue).catch(() => setQueue([]));
    const sync = () => {
      setSyncing(true);
      syncOutbox().catch((e) => console.error("Outbox sync failed", e)).finally(() => {
        setSyncing(false);
        refresh();
      });
    };
    refresh();
    sync();
    window.addEventListener("online", sync);
    window.addEventListener(OUTBOX_EVENT, refresh);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener(OUTBOX_EVENT, refresh);
    };
  }, []);

  if (!queue.length) return null;
  const failed = queue.filter((q) => q.error).length;

  return (
    <div className="fixed top-2 right-2 z-[60] max-w-[calc(100vw-1rem)] text-sm md:top-3 md:right-4">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`ml-auto flex min-h-9 items-center gap-1.5 rounded-full px-3 font-medium shadow-sm ${failed ? "bg-danger text-white" : "bg-amber-500 text-white"}`}
      >
        {syncing ? <RefreshCw className="size-4 animate-spin" aria-hidden="true" /> : <CloudOff className="size-4" aria-hidden="true" />}
        <span className="tabular-nums">{queue.length}</span> pending sync
      </button>
      {open && (
        <ul className="mt-2 w-80 max-w-full divide-y divide-border rounded-lg border border-border bg-surface shadow-lg">
          {queue.map((q) => (
            <li key={q.client_id} className="flex items-start justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium">{q.shop_name}</span>
                <span className="block text-xs text-muted">
                  {q.items.length} line{q.items.length === 1 ? "" : "s"} · saved {new Date(q.queuedAt).toLocaleString()}
                </span>
                {q.error && <span role="alert" className="block text-xs text-danger">{q.error}</span>}
              </span>
              {q.error && (
                <button
                  type="button"
                  onClick={() => window.confirm("Discard this unsynced order?") && deleteOutbox(q.client_id)}
                  className="grid size-9 shrink-0 place-items-center rounded-md hover:bg-surface-muted"
                  aria-label={`Discard order for ${q.shop_name}`}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
