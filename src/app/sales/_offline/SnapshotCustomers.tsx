"use client";

import { useEffect } from "react";
import { saveCustomers, type SnapshotCustomer } from "./db";

/** Stores the customers shown on the picker so the offline order page can list them. */
export function SnapshotCustomers({ customers }: { customers: SnapshotCustomer[] }) {
  useEffect(() => {
    saveCustomers(customers).catch((e) => console.error("Customer snapshot failed", e));
  }, [customers]);
  return null;
}
