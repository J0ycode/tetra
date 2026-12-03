"use client";

import { useActionState, useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { cancelOrder } from "@/app/sales/actions";
import { clearCart } from "@/app/sales/order/new/OrderBuilder";

/** Removes the placed cart from localStorage once the order page is shown, unless it was already rotated. */
export function ClearCart({ customerId, clientId }: { customerId: string; clientId: string | null }) {
  useEffect(() => {
    clearCart(customerId, clientId);
  }, [customerId, clientId]);
  return null;
}

export function CancelButton({ orderId }: { orderId: string }) {
  const [error, action, pending] = useActionState(cancelOrder.bind(null, orderId), null);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm("Cancel this order?")) e.preventDefault();
      }}
    >
      <Button type="submit" variant="danger" loading={pending} className="w-full sm:w-auto lg:w-full">
        {pending ? "Cancelling…" : "Cancel order"}
      </Button>
      <p role="alert" className={error ? "mt-1 text-sm text-danger" : "sr-only"}>{error}</p>
    </form>
  );
}
