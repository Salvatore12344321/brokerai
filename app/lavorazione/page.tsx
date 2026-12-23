import { Suspense } from "react";
import { io } from "next/cache";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { AppShell } from "@/components/app-shell";
import { LavorazioneBoard } from "@/components/lavorazione-board";
import { SectionHeading } from "@/components/section-heading";
import { loadPolicies } from "@/lib/catalog";
import { createServerSupabase } from "@/lib/supabase-server";

export default function LavorazionePage() {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <LavorazioneLive />
    </Suspense>
  );
}

async function LavorazioneLive() {
  await io();
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;
  const { rows, error } = await loadPolicies();

  return (
    <AppShell>
      <div className="flex flex-col gap-8">
        <SectionHeading
          title="Lavorazione"
          text="Seleziona le polizze e apri l'elenco. Da lì modifichi i dati oppure segni l'incasso della quietanza."
        />
        {error ? (
          <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {error}
          </p>
        ) : (
          <LavorazioneBoard rows={rows} />
        )}
      </div>
    </AppShell>
  );
}
