import { Suspense } from "react";
import { io } from "next/cache";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { AppShell } from "@/components/app-shell";
import { PolicyList } from "@/components/policy-list";
import { SectionHeading } from "@/components/section-heading";
import { loadPolicies } from "@/lib/catalog";
import { loadArchive } from "@/lib/archive";
import { loadInformativeSets } from "@/lib/set-informativi";
import { createServerSupabase } from "@/lib/supabase-server";

export default function PolizzePage() {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <PolizzeLive />
    </Suspense>
  );
}

async function PolizzeLive() {
  await io();
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;

  const { rows, error } = await loadPolicies();
  const archive = await loadArchive();
  const library = await loadInformativeSets();
  const sets = library.rows.map((row) => ({
    id: row.id,
    label: [row.codice, row.titolo, row.compagnia].filter(Boolean).join(" — "),
    compagnia: row.compagnia,
  }));

  return (
    <AppShell>
      <div className="flex flex-col gap-8">
        <SectionHeading title="Polizze" />
        {error ? (
          <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {error}
          </p>
        ) : (
          <PolicyList rows={rows} files={archive.byPolicy} sets={sets} />
        )}
      </div>
    </AppShell>
  );
}
