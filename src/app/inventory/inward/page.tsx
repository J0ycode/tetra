import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { PageHeader } from "@/components/ui/Page";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { getProductOptions } from "../_lib/data";
import { InwardForm } from "./InwardForm";

async function Form() {
  return <InwardForm products={await getProductOptions()} />;
}

export default async function Page() {
  const profile = await requireRole("inventory", "admin");
  return (
    <AppShell profile={profile} title="Goods inward">
      <PageHeader title="Goods inward" description="Record stock received from a supplier." />
      <Suspense fallback={<CardSkeleton rows={6} />}>
        <Form />
      </Suspense>
    </AppShell>
  );
}
