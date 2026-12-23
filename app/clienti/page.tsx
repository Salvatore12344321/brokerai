import { Suspense } from "react";
import { io } from "next/cache";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { AppShell } from "@/components/app-shell";
import { ClientList } from "@/components/client-list";
import { SectionHeading } from "@/components/section-heading";
import { loadClients } from "@/lib/catalog";
import { loadArchive } from "@/lib/archive";
import { createServerSupabase } from "@/lib/supabase-server";

export default function ClientiPage() {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <ClientiLive />
    </Suspense>
  );
}

async function ClientiLive() {
  await io();
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;

  const { rows, error } = await loadClients();

  return (
    <AppShell>
      <div className="flex flex-col gap-8">
        <SectionHeading
          title="Clienti"
          text="Anagrafica della persona: identità, codice fiscale e stato di famiglia, quest'ultimo su entrambe le persone. Il libretto resta qui finché non esiste una polizza con la stessa targa."
        />
        {error ? (
          <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {error}
          </p>
        ) : (
          <ClientList rows={rows} files={(await loadArchive()).byClient} />
        )}
      </div>
    </AppShell>
  );
}
