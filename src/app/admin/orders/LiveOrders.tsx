"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BellRing, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Toast = { key: number; text: string };

/** Subscribes to order changes; refreshes the board and toasts new orders. Silent if realtime is unavailable. */
export function LiveOrders() {
  const router = useRouter();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [status, setStatus] = useState<"connecting" | "live" | "offline">("connecting");
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let seq = 0;

    const refreshSoon = () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => router.refresh(), 400);
    };

    const channel = supabase
      .channel("admin-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, async (payload) => {
        refreshSoon();
        if (payload.eventType !== "INSERT") return;
        const row = payload.new as { order_no?: number; customer_id?: string };
        let shop = "a shop";
        if (row.customer_id) {
          const { data } = await supabase.from("customers").select("shop_name").eq("id", row.customer_id).maybeSingle();
          if (data?.shop_name) shop = data.shop_name;
        }
        const key = ++seq;
        setToasts((t) => [...t.slice(-2), { key, text: `New order #${row.order_no ?? ""} from ${shop}` }]);
        setTimeout(() => setToasts((t) => t.filter((x) => x.key !== key)), 8000);
      })
      .subscribe((s) => {
        if (s === "SUBSCRIBED") setStatus("live");
        else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") setStatus("offline");
      });

    return () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      void supabase.removeChannel(channel);
    };
  }, [router]);

  return (
    <>
      <p className="mb-3 flex items-center gap-1.5 text-xs text-fg-2">
        <span
          aria-hidden
          className={
            status === "live" ? "size-2 rounded-full bg-[#1EA672]" : status === "offline" ? "size-2 rounded-full bg-[#A3ACBA]" : "size-2 rounded-full bg-[#F5A623]"
          }
        />
        {status === "live" ? "Live: new orders appear automatically" : status === "offline" ? "Live updates unavailable: refresh to see new orders" : "Connecting to live updates…"}
      </p>
      <div role="status" aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.key}
            className="pointer-events-auto flex items-start gap-2 rounded-lg border border-border bg-surface p-3 text-sm shadow-lg"
          >
            <span className="relative mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[#E4E2FF] text-[#4F46C8]">
              <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-[#635BFF]/30 motion-reduce:hidden" />
              <BellRing className="size-3.5" aria-hidden />
            </span>
            <p className="flex-1 font-medium">{t.text}</p>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setToasts((x) => x.filter((y) => y.key !== t.key))}
              className="grid size-6 place-items-center rounded text-fg-2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
