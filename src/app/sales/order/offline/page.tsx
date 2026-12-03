import type { Metadata } from "next";
import { OfflineOrder } from "./OfflineOrder";

export const metadata: Metadata = { title: "Offline order" };

/** Static page precached by public/sw.js and served as the offline navigation fallback. */
export default function Page() {
  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <OfflineOrder />
    </main>
  );
}
