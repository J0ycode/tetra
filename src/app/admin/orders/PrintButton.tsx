"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/Button";

export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <Button onClick={() => window.print()} className="no-print">
      <Printer className="size-4" aria-hidden />
      {label}
    </Button>
  );
}
