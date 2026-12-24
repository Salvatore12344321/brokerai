import { Suspense } from "react";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { AnagraficaScheda } from "@/components/anagrafica-scheda";
import { AppShell } from "@/components/app-shell";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { isSoggettoTipo, loadSchedaSoggetto } from "@/lib/anagrafiche-soggetto";
import { idDaParametroSoggetto } from "@/lib/anagrafiche-soggetto-shared";
import { createServerSupabase } from "@/lib/supabase-server";

export default function AnagraficaSoggettoPage({
  params,
}: {
  params: Promise<{ kind: string; id: string }>;
}) {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <SchedaLive params={params} />
    </Suspense>
  );
}

async function SchedaLive({ params }: { params: Promise<{ kind: string; id: string }> }) {
  await io();
  const { kind, id: rawId } = await params;
  if (!isSoggettoTipo(kind)) notFound();
  const id = idDaParametroSoggetto(rawId);

  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;

  const scheda = await loadSchedaSoggetto(kind, id);
  if (!scheda) notFound();

  return (
    <AppShell>
      <AnagraficaScheda scheda={scheda} />
    </AppShell>
  );
}
