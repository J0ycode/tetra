import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/Page";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CompanyForm, type CompanyValues } from "./CompanyForm";

export default async function Page() {
  const profile = await requireRole("admin");
  return (
    <AppShell profile={profile} title="Settings">
      <PageHeader title="Settings" description="Company details printed on new invoices." />
      <Suspense fallback={<CardSkeleton rows={4} />}>
        <Company />
      </Suspense>
    </AppShell>
  );
}

async function Company() {
  const supabase = await createClient();
  const { data } = await supabase.from("company").select("name, gstin, state_code, address").eq("id", 1).maybeSingle();
  return (
    <Card className="max-w-2xl">
      <CardHeader title="Company" description="Existing invoices keep the details they were issued with." />
      <CardBody>
        <CompanyForm company={data as CompanyValues | null} />
      </CardBody>
    </Card>
  );
}
