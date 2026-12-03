import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { PageHeader } from "@/components/ui/Page";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { getProductOptions } from "../_lib/data";
import { AdjustForm } from "./AdjustForm";

async function Form() {
  return <AdjustForm products={await getProductOptions()} />;
}

export default async function Page() {
  const profile = await requireRole("inventory", "admin");
  return (
    <AppShell profile={profile} title="Adjust stock">
      <PageHeader title="Adjust stock" description="Correct on-hand stock for damage, expiry, samples or a count difference." />
      <Suspense fallback={<CardSkeleton rows={4} />}>
        <Form />
      </Suspense>
    </AppShell>
  );
}
