import { Suspense } from "react";
import { io } from "next/cache";
import { caricaHubProvvigioniAction } from "@/app/actions/nodi-provvigionali";
import { AppShell } from "@/components/app-shell";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { ProvvigioniHub } from "@/components/provvigioni-hub";
import { ProvvigioniPuliziaDemo } from "@/components/provvigioni-pulizia-demo";
import { createServerSupabase } from "@/lib/supabase-server";

export default function ProvvigioniPage() {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <ProvvigioniListaLive />
    </Suspense>
  );
}

async function ProvvigioniListaLive() {
  await io();
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;

  const hub = await caricaHubProvvigioniAction();

  return (
    <AppShell wide>
      <div className="flex flex-col gap-6">
        <div>
          <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">PROVVIGIONI</p>
          <h1 className="mt-1 font-serif text-3xl text-[#14222e]">Ambiti aliquote</h1>
          <p className="mt-1 text-sm text-[#5e584f]">
            Mandati diretti, accordi con intermediari partner e assegnazioni ai subagenti restano separati. Carica gli
            schemi da Anagrafiche → Documenti.
          </p>
        </div>

        <ProvvigioniPuliziaDemo />

        {!hub.ok ? (
          <p className="rounded-2xl bg-[#f8ece4] px-4 py-3 text-sm text-[#8a3d16]" role="alert">
            {hub.error}
          </p>
        ) : (
          <ProvvigioniHub hub={hub.hub} />
        )}
      </div>
    </AppShell>
  );
}
