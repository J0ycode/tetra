"use client";

import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/Page";

export default function InventoryError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md space-y-3 p-6">
      <ErrorState>Could not load the store dashboard. Please try again.</ErrorState>
      <Button variant="secondary" onClick={reset}>
        Retry
      </Button>
    </div>
  );
}
